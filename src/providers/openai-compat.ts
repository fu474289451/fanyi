import type {
  OpenAICompatConfig,
  TestAIConnectionResponse,
  TranslationScene,
  TranslationStyle,
} from '../shared/types';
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

export function isDeepSeekEndpoint(ai: OpenAICompatConfig): boolean {
  return (
    ai.preset === 'deepseek' ||
    /(^|\.)deepseek\.com/i.test(ai.baseUrl) ||
    /^deepseek-/i.test(ai.model.trim())
  );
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
  error?: {
    message?: string;
  };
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
): Promise<string> {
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
        return content;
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
  contextSummary?: string;
  recentDialogue?: string[];
}): Promise<string[]> {
  if (params.texts.length === 0) return [];

  const systemPrompt =
    params.scene === 'subtitle'
      ? buildSubtitleSystemPrompt({
          targetLang: params.targetLang,
          style: params.style,
          contextSummary: params.contextSummary,
          recentDialogue: params.recentDialogue,
          customPromptNote: params.ai.customPromptNote,
        })
      : buildArticleSystemPrompt({
          targetLang: params.targetLang,
          style: params.style,
          highlightKeyPoints: params.highlightKeyPoints,
          contextSummary: params.contextSummary,
          customPromptNote: params.ai.customPromptNote,
        });

  const userPayload = encodeBatchPayload(params.texts);
  const raw = await callChatCompletion(
    params.ai,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPayload },
    ],
    { temperature: 0.25 },
  );

  const decoded = decodeBatchPayload(raw, params.texts.length);

  // Retry only missing indices individually so partial failures stay clean
  const missingIndices: number[] = [];
  for (let i = 0; i < decoded.length; i++) {
    if (decoded[i] === null) missingIndices.push(i);
  }

  if (missingIndices.length > 0) {
    await Promise.all(
      missingIndices.map(async (idx) => {
        const singleRaw = await callChatCompletion(
          params.ai,
          [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: encodeBatchPayload([params.texts[idx]]) },
          ],
          { temperature: 0.2, retries: 1 },
        );
        const singleDecoded = decodeBatchPayload(singleRaw, 1);
        decoded[idx] = singleDecoded[0] ?? singleRaw.trim();
      }),
    );
  }

  return decoded.map((val, idx) => (val && val.trim() ? val.trim() : params.texts[idx]));
}

export async function summarizeContextWithAI(params: {
  ai: OpenAICompatConfig;
  title: string;
  sampleText: string;
  scene: TranslationScene;
  targetLang: string;
}): Promise<string> {
  const { system, user } = buildContextSummaryPrompt({
    title: params.title,
    sampleText: params.sampleText,
    scene: params.scene,
    targetLang: params.targetLang,
  });

  return callChatCompletion(
    params.ai,
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { temperature: 0.2, timeoutMs: 20_000, retries: 0, maxTokens: 600 },
  );
}

export async function testAIConnection(ai: OpenAICompatConfig): Promise<TestAIConnectionResponse> {
  const started = Date.now();
  try {
    const sample = await callChatCompletion(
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
