import type {
  DeepSeekBalanceInfo,
  OpenAICompatConfig,
  TestAIConnectionResponse,
  TokenUsage,
  TranslationScene,
  TranslationStyle,
} from '../shared/types';
import {
  addTokenUsage,
  emptyTokenUsage,
  isDeepSeekConfig,
  normalizeTokenUsage,
  type RawApiUsage,
} from '../shared/usage';
import {
  buildArticleSystemPrompt,
  buildContextSummaryPrompt,
  buildSubtitleSystemPrompt,
  decodeBatchPayload,
  encodeBatchPayload,
} from './prompts';

export function buildChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('请先填写 API Base URL');
  }
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

export function buildDeepSeekBalanceUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) {
    return 'https://api.deepseek.com/user/balance';
  }
  try {
    const parsed = new URL(trimmed);
    return `${parsed.origin}/user/balance`;
  } catch {
    return 'https://api.deepseek.com/user/balance';
  }
}

export function isDeepSeekEndpoint(ai: OpenAICompatConfig): boolean {
  return isDeepSeekConfig(ai);
}

interface ContentPart {
  type?: string;
  text?: string;
}

interface ChatCompletionResult {
  choices?: Array<{
    finish_reason?: string;
    message?: {
      content?: string | ContentPart[];
      reasoning_content?: string;
    };
  }>;
  usage?: RawApiUsage;
  error?: {
    message?: string;
  };
}

interface DeepSeekBalanceApiResponse {
  is_available?: boolean;
  balance_infos?: Array<{
    currency?: string;
    total_balance?: string;
    granted_balance?: string;
    topped_up_balance?: string;
  }>;
  error?: {
    message?: string;
  };
}

export async function fetchDeepSeekBalance(ai: OpenAICompatConfig): Promise<DeepSeekBalanceInfo> {
  if (!isDeepSeekEndpoint(ai)) {
    throw new Error('当前接口不是 DeepSeek，不支持查询账户余额');
  }
  const apiKey = ai.apiKey.trim();
  if (!apiKey) {
    throw new Error('尚未填写 DeepSeek API Key');
  }

  const url = buildDeepSeekBalanceUrl(ai.baseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
    });

    const text = await resp.text();
    let data: DeepSeekBalanceApiResponse | null = null;
    try {
      data = JSON.parse(text) as DeepSeekBalanceApiResponse;
    } catch {
      // non-JSON response
    }

    if (!resp.ok) {
      const apiMsg = data?.error?.message || text.slice(0, 120) || `HTTP ${resp.status}`;
      if (resp.status === 401 || resp.status === 403) {
        throw new Error(`余额查询失败：API Key 无效或无权限 (${resp.status})`);
      }
      throw new Error(`余额查询失败 (${resp.status})：${apiMsg}`);
    }

    const infos = Array.isArray(data?.balance_infos) ? data.balance_infos : [];
    if (infos.length === 0) {
      throw new Error('余额接口未返回账户明细');
    }

    const cnyEntry = infos.find((item) => item.currency?.toUpperCase() === 'CNY');
    const positiveCny = cnyEntry && Number.parseFloat(cnyEntry.total_balance ?? '0') > 0 ? cnyEntry : null;
    const firstPositive = infos.find((item) => Number.parseFloat(item.total_balance ?? '0') > 0);
    const chosen = positiveCny ?? cnyEntry ?? firstPositive ?? infos[0];
    const currency: 'CNY' | 'USD' = chosen.currency?.toUpperCase() === 'USD' ? 'USD' : 'CNY';

    return {
      isAvailable: Boolean(data?.is_available),
      currency,
      totalBalance: String(chosen.total_balance ?? '0.00'),
      grantedBalance: String(chosen.granted_balance ?? '0.00'),
      toppedUpBalance: String(chosen.topped_up_balance ?? '0.00'),
      fetchedAt: Date.now(),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('余额查询超时，请稍后重试');
    }
    throw err instanceof Error ? err : new Error(String(err));
  } finally {
    clearTimeout(timer);
  }
}

function extractMessageContent(raw: string | ContentPart[] | undefined): string {
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw)) {
    return raw
      .map((part) => (part && typeof part.text === 'string' ? part.text : ''))
      .join('')
      .trim();
  }
  return '';
}

async function callChatCompletion(
  ai: OpenAICompatConfig,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  options: { temperature?: number; timeoutMs?: number; retries?: number; maxTokens?: number } = {},
): Promise<{ content: string; usage: TokenUsage }> {
  const apiKey = ai.apiKey.trim();
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(ai.baseUrl.trim());
  if (!apiKey && !isLocal) {
    throw new Error('尚未填写 API Key，请在设置页配置或切换回免费 Google 翻译');
  }
  if (!ai.model.trim()) {
    throw new Error('尚未填写模型名称（例如 deepseek-flash）');
  }

  const url = buildChatCompletionsUrl(ai.baseUrl);
  const timeoutMs = options.timeoutMs ?? 35_000;
  const retries = options.retries ?? 1;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const bodyObj: Record<string, unknown> = {
    model: ai.model.trim(),
    messages,
    temperature: options.temperature ?? 0.25,
    stream: false,
  };
  if (isDeepSeekEndpoint(ai)) {
    bodyObj.thinking = { type: 'disabled' };
  }
  if (options.maxTokens) {
    bodyObj.max_tokens = options.maxTokens;
  }

  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyObj),
        signal: controller.signal,
      });

      const text = await resp.text();
      let data: ChatCompletionResult | null = null;
      try {
        data = JSON.parse(text) as ChatCompletionResult;
      } catch {
        // non-JSON response
      }

      if (resp.ok) {
        if (!data) {
          throw new Error('接口返回非 JSON 内容，请检查 Base URL 是否正确（如 https://api.deepseek.com）');
        }
        const choice = data.choices?.[0];
        const content = extractMessageContent(choice?.message?.content);
        if (!content) {
          const hasReasoning =
            typeof choice?.message?.reasoning_content === 'string' &&
            choice.message.reasoning_content.trim().length > 0;
          if (hasReasoning) {
            if (choice?.finish_reason === 'length') {
              throw new Error('模型思考过程耗尽了输出上限，未生成译文（请升级插件或增大输出上限）');
            }
            throw new Error('模型仅输出了思考过程（reasoning_content），未生成最终译文');
          }
          const suffix = choice?.finish_reason ? `（finish_reason: ${choice.finish_reason}）` : '';
          throw new Error(`模型返回内容为空${suffix}`);
        }
        return {
          content,
          usage: normalizeTokenUsage(data.usage),
        };
      }

      const apiMsg = data?.error?.message || text.slice(0, 180) || `HTTP ${resp.status}`;
      if (resp.status === 401 || resp.status === 403) {
        throw new Error(`API Key 无效或无权限 (${resp.status})：${apiMsg}`);
      }
      if (resp.status === 404) {
        throw new Error(`接口或模型不存在 (${resp.status})：请检查 Base URL 与模型名`);
      }

      lastError = new Error(`AI 请求失败 (${resp.status})：${apiMsg}`);
      if ((resp.status === 429 || resp.status >= 500) && attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
        continue;
      }
      throw lastError;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        lastError = new Error('AI 请求超时，请稍后重试');
      } else {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
      if (attempt < retries && !lastError.message.includes('API Key') && !lastError.message.includes('不存在')) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      throw lastError;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new Error('AI 请求失败');
}

export async function translateWithOpenAICompat(params: {
  texts: string[];
  ai: OpenAICompatConfig;
  targetLang: string;
  scene: TranslationScene;
  style: TranslationStyle;
  highlightKeyPoints: boolean;
  title?: string;
  contextSummary?: string;
  prevContext?: string[];
  nextContext?: string[];
}): Promise<{ translations: string[]; usage: TokenUsage }> {
  if (params.texts.length === 0) {
    return { translations: [], usage: emptyTokenUsage() };
  }

  const systemPrompt =
    params.scene === 'subtitle'
      ? buildSubtitleSystemPrompt({
          targetLang: params.targetLang,
          style: params.style,
          title: params.title,
          contextSummary: params.contextSummary,
          customPromptNote: params.ai.customPromptNote,
        })
      : buildArticleSystemPrompt({
          targetLang: params.targetLang,
          style: params.style,
          highlightKeyPoints: params.highlightKeyPoints,
          title: params.title,
          contextSummary: params.contextSummary,
          customPromptNote: params.ai.customPromptNote,
        });

  const userPayload = encodeBatchPayload(params.texts, {
    prevContext: params.prevContext,
    nextContext: params.nextContext,
  });
  const firstRes = await callChatCompletion(
    params.ai,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPayload },
    ],
    { temperature: 0.25 },
  );
  let totalUsage = firstRes.usage;

  const decoded = decodeBatchPayload(firstRes.content, params.texts.length);

  // Retry only missing indices individually so partial failures stay clean
  const missingIndices: number[] = [];
  for (let i = 0; i < decoded.length; i++) {
    if (decoded[i] === null) missingIndices.push(i);
  }

  if (missingIndices.length > 0) {
    const retryUsages = await Promise.all(
      missingIndices.map(async (idx) => {
        const singlePrev = idx > 0 ? [params.texts[idx - 1]] : params.prevContext;
        const singleNext = idx + 1 < params.texts.length ? [params.texts[idx + 1]] : params.nextContext;
        const singleRes = await callChatCompletion(
          params.ai,
          [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: encodeBatchPayload([params.texts[idx]], {
                prevContext: singlePrev,
                nextContext: singleNext,
              }),
            },
          ],
          { temperature: 0.2, retries: 1 },
        );
        const singleDecoded = decodeBatchPayload(singleRes.content, 1);
        decoded[idx] = singleDecoded[0] ?? singleRes.content.trim();
        return singleRes.usage;
      }),
    );
    for (const u of retryUsages) {
      totalUsage = addTokenUsage(totalUsage, u);
    }
  }

  return {
    translations: decoded.map((val, idx) => (val && val.trim() ? val.trim() : params.texts[idx])),
    usage: totalUsage,
  };
}

export async function summarizeContextWithAI(params: {
  ai: OpenAICompatConfig;
  title: string;
  sampleText: string;
  scene: TranslationScene;
  targetLang: string;
}): Promise<{ summary: string; usage: TokenUsage }> {
  const { system, user } = buildContextSummaryPrompt({
    title: params.title,
    sampleText: params.sampleText,
    scene: params.scene,
    targetLang: params.targetLang,
  });

  const res = await callChatCompletion(
    params.ai,
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { temperature: 0.2, timeoutMs: 20_000, retries: 0, maxTokens: 600 },
  );
  return { summary: res.content, usage: res.usage };
}

export async function testAIConnection(ai: OpenAICompatConfig): Promise<TestAIConnectionResponse> {
  const started = Date.now();
  try {
    const { content: sample } = await callChatCompletion(
      ai,
      [
        {
          role: 'system',
          content: 'Translate the user sentence into natural Simplified Chinese. Output only the translation.',
        },
        {
          role: 'user',
          content: 'Good tools disappear into your workflow.',
        },
      ],
      { temperature: 0.2, timeoutMs: 15_000, retries: 0, maxTokens: 512 },
    );
    return {
      ok: true,
      latencyMs: Date.now() - started,
      model: ai.model.trim(),
      sample,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      model: ai.model.trim(),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
