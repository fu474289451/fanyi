import type {
  DeepSeekBalanceInfo,
  OpenAICompatConfig,
  SessionUsageInfo,
  TokenUsage,
  UsageStatsBucket,
  UsageSummaryResponse,
} from './types';

export const USAGE_STORAGE_KEY = 'qingyi_usage_stats';

export interface RawApiUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
  prompt_tokens_details?: {
    cached_tokens?: number;
  };
}

interface StoredUsageStats {
  todayDate: string;
  today: UsageStatsBucket;
  total: UsageStatsBucket;
  balance: DeepSeekBalanceInfo | null;
  balanceError: string | null;
}

interface RateCard {
  hit: number;
  miss: number;
  output: number;
}

// Official 2026 DeepSeek pricing (per 1M tokens)
const DEEPSEEK_FLASH_CNY_PEAK: RateCard = { hit: 0.04, miss: 2.0, output: 8.0 };
const DEEPSEEK_FLASH_CNY_OFF: RateCard = { hit: 0.02, miss: 1.0, output: 4.0 };
const DEEPSEEK_FLASH_USD_PEAK: RateCard = { hit: 0.006, miss: 0.3, output: 1.2 };
const DEEPSEEK_FLASH_USD_OFF: RateCard = { hit: 0.003, miss: 0.15, output: 0.6 };

const DEEPSEEK_PRO_CNY_PEAK: RateCard = { hit: 0.3, miss: 9.0, output: 27.0 };
const DEEPSEEK_PRO_CNY_OFF: RateCard = { hit: 0.15, miss: 4.5, output: 13.5 };
const DEEPSEEK_PRO_USD_PEAK: RateCard = { hit: 0.045, miss: 1.32, output: 3.96 };
const DEEPSEEK_PRO_USD_OFF: RateCard = { hit: 0.0225, miss: 0.66, output: 1.98 };

export function isDeepSeekConfig(
  ai: Pick<OpenAICompatConfig, 'preset' | 'baseUrl' | 'model'>,
): boolean {
  return (
    ai.preset === 'deepseek' ||
    /(^|\.)deepseek\.com/i.test(ai.baseUrl) ||
    /^deepseek-/i.test(ai.model.trim())
  );
}

export function emptyTokenUsage(): TokenUsage {
  return {
    promptCacheHitTokens: 0,
    promptCacheMissTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
  };
}

export function emptyUsageBucket(): UsageStatsBucket {
  return {
    requests: 0,
    promptCacheHitTokens: 0,
    promptCacheMissTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    costCny: 0,
    costUsd: 0,
  };
}

export function emptySessionUsage(isDeepSeek = false): SessionUsageInfo {
  return {
    requests: 0,
    promptTokens: 0,
    promptCacheHitTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    costCny: 0,
    costUsd: 0,
    isDeepSeek,
  };
}

export function addTokenUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    promptCacheHitTokens: a.promptCacheHitTokens + b.promptCacheHitTokens,
    promptCacheMissTokens: a.promptCacheMissTokens + b.promptCacheMissTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}

export function normalizeTokenUsage(raw?: RawApiUsage | null): TokenUsage {
  if (!raw || typeof raw !== 'object') {
    return emptyTokenUsage();
  }
  const hit = Math.max(
    0,
    Number(raw.prompt_cache_hit_tokens ?? raw.prompt_tokens_details?.cached_tokens ?? 0) || 0,
  );
  const miss =
    raw.prompt_cache_miss_tokens !== undefined
      ? Math.max(0, Number(raw.prompt_cache_miss_tokens) || 0)
      : Math.max(0, (Number(raw.prompt_tokens) || 0) - hit);
  const completion = Math.max(0, Number(raw.completion_tokens) || 0);
  const computedTotal = hit + miss + completion;
  const total = Math.max(computedTotal, Number(raw.total_tokens) || 0);

  return {
    promptCacheHitTokens: hit,
    promptCacheMissTokens: miss,
    completionTokens: completion,
    totalTokens: total,
  };
}

// Beijing Time (UTC+8) Mon-Fri 09:00-12:00 and 14:00-18:00 are peak hours; all others are off-peak (half price).
export function isDeepSeekPeakTime(date: Date = new Date()): boolean {
  const bj = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const day = bj.getUTCDay();
  const hour = bj.getUTCHours();
  return day >= 1 && day <= 5 && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18));
}

function applyRateCard(usage: TokenUsage, rate: RateCard): number {
  return (
    (usage.promptCacheHitTokens * rate.hit +
      usage.promptCacheMissTokens * rate.miss +
      usage.completionTokens * rate.output) /
    1_000_000
  );
}

export function calculateDeepSeekCost(
  model: string,
  usage: TokenUsage,
  now: Date = new Date(),
): { costCny: number; costUsd: number; isPeak: boolean } {
  const isPeak = isDeepSeekPeakTime(now);
  const isPro = /pro|reasoner/i.test(model);

  const cnyRate = isPro
    ? isPeak
      ? DEEPSEEK_PRO_CNY_PEAK
      : DEEPSEEK_PRO_CNY_OFF
    : isPeak
      ? DEEPSEEK_FLASH_CNY_PEAK
      : DEEPSEEK_FLASH_CNY_OFF;

  const usdRate = isPro
    ? isPeak
      ? DEEPSEEK_PRO_USD_PEAK
      : DEEPSEEK_PRO_USD_OFF
    : isPeak
      ? DEEPSEEK_FLASH_USD_PEAK
      : DEEPSEEK_FLASH_USD_OFF;

  return {
    costCny: applyRateCard(usage, cnyRate),
    costUsd: applyRateCard(usage, usdRate),
    isPeak,
  };
}

export function formatCost(amount: number, currency: 'CNY' | 'USD' = 'CNY'): string {
  const sym = currency === 'USD' ? '$' : '¥';
  if (!Number.isFinite(amount) || amount <= 0) return `${sym}0.00`;
  if (amount < 0.0001) return `<${sym}0.0001`;
  if (amount < 0.1) return `${sym}${amount.toFixed(4)}`;
  if (amount < 10) return `${sym}${amount.toFixed(3)}`;
  return `${sym}${amount.toFixed(2)}`;
}

export function formatBalance(balanceStr: string, currency: 'CNY' | 'USD' = 'CNY'): string {
  const sym = currency === 'USD' ? '$' : '¥';
  const num = Number.parseFloat(balanceStr);
  if (!Number.isFinite(num)) return `${sym}--`;
  return `${sym}${num.toFixed(2)}`;
}

export function formatTokenCount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens < 1000) return String(Math.round(tokens));
  if (tokens < 1_000_000) return `${(tokens / 1000).toFixed(1)}k`;
  return `${(tokens / 1_000_000).toFixed(2)}M`;
}

export function getCacheHitRate(promptCacheHitTokens: number, promptTokens: number): number {
  if (!promptTokens || promptTokens <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((promptCacheHitTokens / promptTokens) * 100)));
}

function getLocalDateString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function sanitizeBucket(raw: Partial<UsageStatsBucket> | undefined): UsageStatsBucket {
  if (!raw || typeof raw !== 'object') return emptyUsageBucket();
  return {
    requests: Number(raw.requests) || 0,
    promptCacheHitTokens: Number(raw.promptCacheHitTokens) || 0,
    promptCacheMissTokens: Number(raw.promptCacheMissTokens) || 0,
    completionTokens: Number(raw.completionTokens) || 0,
    totalTokens: Number(raw.totalTokens) || 0,
    costCny: Number(raw.costCny) || 0,
    costUsd: Number(raw.costUsd) || 0,
  };
}

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

let writeChain: Promise<unknown> = Promise.resolve();

function serializeWrite<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeChain.then(fn, fn);
  writeChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function readStoredUsage(now: Date = new Date()): Promise<StoredUsageStats> {
  const todayDate = getLocalDateString(now);
  const fallback: StoredUsageStats = {
    todayDate,
    today: emptyUsageBucket(),
    total: emptyUsageBucket(),
    balance: null,
    balanceError: null,
  };

  if (!hasChromeStorage()) return fallback;

  const data = await chrome.storage.local.get(USAGE_STORAGE_KEY);
  const stored = data?.[USAGE_STORAGE_KEY] as Partial<StoredUsageStats> | undefined;
  if (!stored || typeof stored !== 'object') return fallback;

  const isSameDay = stored.todayDate === todayDate;
  return {
    todayDate,
    today: isSameDay ? sanitizeBucket(stored.today) : emptyUsageBucket(),
    total: sanitizeBucket(stored.total),
    balance: stored.balance ?? null,
    balanceError: stored.balanceError ?? null,
  };
}

function toSummaryResponse(stored: StoredUsageStats, now: Date = new Date()): UsageSummaryResponse {
  return {
    ok: true,
    todayDate: stored.todayDate,
    today: stored.today,
    total: stored.total,
    balance: stored.balance,
    balanceError: stored.balanceError,
    isPeakNow: isDeepSeekPeakTime(now),
  };
}

export async function getUsageSummary(now: Date = new Date()): Promise<UsageSummaryResponse> {
  const stored = await readStoredUsage(now);
  return toSummaryResponse(stored, now);
}

function accumulateBucket(
  bucket: UsageStatsBucket,
  usage: TokenUsage,
  costCny: number,
  costUsd: number,
): UsageStatsBucket {
  return {
    requests: bucket.requests + 1,
    promptCacheHitTokens: bucket.promptCacheHitTokens + usage.promptCacheHitTokens,
    promptCacheMissTokens: bucket.promptCacheMissTokens + usage.promptCacheMissTokens,
    completionTokens: bucket.completionTokens + usage.completionTokens,
    totalTokens: bucket.totalTokens + usage.totalTokens,
    costCny: bucket.costCny + costCny,
    costUsd: bucket.costUsd + costUsd,
  };
}

export async function recordAIUsage(params: {
  model: string;
  isDeepSeek: boolean;
  usage: TokenUsage;
  now?: Date;
}): Promise<{ costCny: number; costUsd: number }> {
  const now = params.now ?? new Date();
  const { costCny, costUsd } = params.isDeepSeek
    ? calculateDeepSeekCost(params.model, params.usage, now)
    : { costCny: 0, costUsd: 0 };

  if (!hasChromeStorage()) {
    return { costCny, costUsd };
  }

  await serializeWrite(async () => {
    const stored = await readStoredUsage(now);
    const updated: StoredUsageStats = {
      ...stored,
      today: accumulateBucket(stored.today, params.usage, costCny, costUsd),
      total: accumulateBucket(stored.total, params.usage, costCny, costUsd),
    };
    await chrome.storage.local.set({ [USAGE_STORAGE_KEY]: updated });
  });

  return { costCny, costUsd };
}

export async function saveBalanceResult(
  balance: DeepSeekBalanceInfo | null,
  balanceError: string | null,
): Promise<UsageSummaryResponse> {
  const now = new Date();
  return serializeWrite(async () => {
    const stored = await readStoredUsage(now);
    const updated: StoredUsageStats = {
      ...stored,
      balance,
      balanceError,
    };
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [USAGE_STORAGE_KEY]: updated });
    }
    return toSummaryResponse(updated, now);
  });
}

export async function resetUsageStats(): Promise<UsageSummaryResponse> {
  const now = new Date();
  return serializeWrite(async () => {
    const stored = await readStoredUsage(now);
    const updated: StoredUsageStats = {
      todayDate: getLocalDateString(now),
      today: emptyUsageBucket(),
      total: emptyUsageBucket(),
      balance: stored.balance,
      balanceError: stored.balanceError,
    };
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [USAGE_STORAGE_KEY]: updated });
    }
    return toSummaryResponse(updated, now);
  });
}
