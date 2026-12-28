import {
  getCachedContext,
  getCachedTranslation,
  makeContextCacheKey,
  makeTranslationCacheKey,
  setCachedContext,
  setCachedTranslation,
} from '../shared/cache';
import { stripEmphasisMarkup } from '../shared/markup';
import type {
  ProviderId,
  SummarizeContextResponse,
  SyncableConfig,
  TokenUsage,
  TranslateBatchResponse,
  TranslationScene,
} from '../shared/types';
import {
  calculateDeepSeekCost,
  isDeepSeekConfig,
  recordAIUsage,
} from '../shared/usage';
import { translateWithGoogleFree } from './google-free';
import { summarizeContextWithAI, translateWithOpenAICompat } from './openai-compat';

export async function translateSegments(params: {
  texts: string[];
  config: SyncableConfig;
  scene: TranslationScene;
  targetLang?: string;
  providerOverride?: ProviderId;
  title?: string;
  contextSummary?: string;
  prevContext?: string[];
  nextContext?: string[];
  highlightKeyPoints?: boolean;
  skipCache?: boolean;
}): Promise<TranslateBatchResponse> {
  const targetLang = params.targetLang || params.config.targetLang;
  const provider: ProviderId =
    params.providerOverride ||
    (params.scene === 'subtitle' ? params.config.youtubeProvider : params.config.webProvider);
  const highlight =
    provider === 'openai-compat' &&
    params.scene === 'article' &&
    (params.highlightKeyPoints ?? params.config.web.highlightKeyPoints);

  if (params.texts.length === 0) {
    return { ok: true, translations: [], providerUsed: provider, cacheHits: 0 };
  }

  const results: string[] = new Array(params.texts.length).fill('');
  const cacheKeys: string[] = new Array(params.texts.length).fill('');
  const missingIndices: number[] = [];
  const missingTexts: string[] = [];
  let cacheHits = 0;

  for (let i = 0; i < params.texts.length; i++) {
    const text = params.texts[i];
    if (!text.trim()) {
      results[i] = '';
      continue;
    }

    const key = makeTranslationCacheKey({
      provider,
      model: params.config.ai.model.trim(),
      style: params.config.style,
      highlightKeyPoints: highlight,
      targetLang,
      scene: params.scene,
      text,
    });
    cacheKeys[i] = key;

    if (!params.skipCache) {
      const hit = await getCachedTranslation(key);
      if (hit !== null) {
        results[i] = params.scene === 'subtitle' ? stripEmphasisMarkup(hit) : hit;
        cacheHits++;
        continue;
      }
    }

    missingIndices.push(i);
    missingTexts.push(text);
  }

  if (missingTexts.length === 0) {
    return { ok: true, translations: results, providerUsed: provider, cacheHits };
  }

  try {
    let fetched: string[];
    let usage: TokenUsage | undefined;
    let costCny: number | undefined;
    let costUsd: number | undefined;
    let isDeepSeek: boolean | undefined;

    if (provider === 'openai-compat') {
      const aiRes = await translateWithOpenAICompat({
        texts: missingTexts,
        ai: params.config.ai,
        targetLang,
        scene: params.scene,
        style: params.config.style,
        highlightKeyPoints: highlight,
        title: params.title,
        contextSummary: params.config.smartContext ? params.contextSummary : undefined,
        prevContext: params.prevContext,
        nextContext: params.nextContext,
      });
      fetched = aiRes.translations;
      usage = aiRes.usage;
      isDeepSeek = isDeepSeekConfig(params.config.ai);

      try {
        const recorded = await recordAIUsage({
          model: params.config.ai.model,
          isDeepSeek,
          usage,
        });
        costCny = recorded.costCny;
        costUsd = recorded.costUsd;
      } catch {
        if (isDeepSeek) {
          const fallback = calculateDeepSeekCost(params.config.ai.model, usage);
          costCny = fallback.costCny;
          costUsd = fallback.costUsd;
        } else {
          costCny = 0;
          costUsd = 0;
        }
      }
    } else {
      fetched = await translateWithGoogleFree(missingTexts, targetLang);
    }

    for (let j = 0; j < missingIndices.length; j++) {
      const idx = missingIndices[j];
      let out = fetched[j] ?? missingTexts[j];
      if (params.scene === 'subtitle') {
        out = stripEmphasisMarkup(out);
      }
      results[idx] = out;
      if (cacheKeys[idx] && out.trim()) {
        void setCachedTranslation(cacheKeys[idx], out);
      }
    }

    return {
      ok: true,
      translations: results,
      providerUsed: provider,
      cacheHits,
      usage,
      costCny,
      costUsd,
      isDeepSeek,
    };
  } catch (err) {
    return {
      ok: false,
      translations: results,
      providerUsed: provider,
      cacheHits,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function generateContextSummary(params: {
  urlOrId: string;
  title: string;
  sampleText: string;
  scene: TranslationScene;
  config: SyncableConfig;
  targetLang?: string;
}): Promise<SummarizeContextResponse> {
  const provider: ProviderId =
    params.scene === 'subtitle' ? params.config.youtubeProvider : params.config.webProvider;
  if (!params.config.smartContext || provider !== 'openai-compat') {
    return { ok: true, summary: '' };
  }
  const targetLang = params.targetLang || params.config.targetLang;
  const cacheKey = makeContextCacheKey({
    urlOrId: params.urlOrId,
    targetLang,
    scene: params.scene,
    model: params.config.ai.model.trim(),
  });

  const cached = await getCachedContext(cacheKey);
  if (cached !== null) {
    return { ok: true, summary: cached, cached: true };
  }

  try {
    const { summary, usage } = await summarizeContextWithAI({
      ai: params.config.ai,
      title: params.title,
      sampleText: params.sampleText,
      scene: params.scene,
      targetLang,
    });
    const isDeepSeek = isDeepSeekConfig(params.config.ai);
    let costCny = 0;
    let costUsd = 0;
    try {
      const recorded = await recordAIUsage({
        model: params.config.ai.model,
        isDeepSeek,
        usage,
      });
      costCny = recorded.costCny;
      costUsd = recorded.costUsd;
    } catch {
      if (isDeepSeek) {
        const fallback = calculateDeepSeekCost(params.config.ai.model, usage);
        costCny = fallback.costCny;
        costUsd = fallback.costUsd;
      }
    }

    if (summary.trim()) {
      void setCachedContext(cacheKey, summary.trim());
    }
    return {
      ok: true,
      summary: summary.trim(),
      cached: false,
      usage,
      costCny,
      costUsd,
      isDeepSeek,
    };
  } catch (err) {
    return {
      ok: false,
      summary: '',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
