import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildChatCompletionsUrl,
  isDeepSeekEndpoint,
  testAIConnection,
  translateWithOpenAICompat,
} from '../providers/openai-compat';
import type { OpenAICompatConfig } from '../shared/types';

const deepseekCfg: OpenAICompatConfig = {
  preset: 'deepseek',
  baseUrl: 'https://api.deepseek.com',
  apiKey: 'sk-test-key',
  model: 'deepseek-flash',
  customPromptNote: '',
};

describe('OpenAI-compatible (DeepSeek) provider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes chat completions URL cleanly', () => {
    expect(buildChatCompletionsUrl('https://api.deepseek.com')).toBe(
      'https://api.deepseek.com/chat/completions',
    );
    expect(buildChatCompletionsUrl('https://api.deepseek.com/v1/')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(buildChatCompletionsUrl('https://example.com/v1/chat/completions')).toBe(
      'https://example.com/v1/chat/completions',
    );
  });

  it('detects DeepSeek endpoints accurately', () => {
    expect(isDeepSeekEndpoint(deepseekCfg)).toBe(true);
    expect(
      isDeepSeekEndpoint({
        preset: 'custom',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-x',
        model: 'custom-model',
        customPromptNote: '',
      }),
    ).toBe(true);
    expect(
      isDeepSeekEndpoint({
        preset: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-x',
        model: 'gpt-4o-mini',
        customPromptNote: '',
      }),
    ).toBe(false);
  });

  it('sends batch XML request with thinking disabled for DeepSeek and retries only missing IDs', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '<p id="0">==第一句重点==</p>' } }],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '<p id="0">第二句补译</p>' } }],
          }),
          { status: 200 },
        ),
      );

    const out = await translateWithOpenAICompat({
      texts: ['First sentence', 'Second sentence'],
      ai: deepseekCfg,
      targetLang: 'zh-CN',
      scene: 'article',
      style: 'natural',
      highlightKeyPoints: true,
      contextSummary: '测试上下文',
    });

    expect(out).toEqual(['==第一句重点==', '第二句补译']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(firstBody.model).toBe('deepseek-flash');
    expect(firstBody.thinking).toEqual({ type: 'disabled' });
    expect(firstBody.messages[0].content).toContain('测试上下文');
  });

  it('does not send DeepSeek thinking parameter to non-DeepSeek OpenAI endpoints', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '<p id="0">你好</p>' } }],
        }),
        { status: 200 },
      ),
    );

    const openaiCfg: OpenAICompatConfig = {
      preset: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-openai-test',
      model: 'gpt-4o-mini',
      customPromptNote: '',
    };

    const out = await translateWithOpenAICompat({
      texts: ['Hello'],
      ai: openaiCfg,
      targetLang: 'zh-CN',
      scene: 'article',
      style: 'natural',
      highlightKeyPoints: false,
    });

    expect(out).toEqual(['你好']);
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.thinking).toBeUndefined();
  });

  it('tests AI connection with thinking disabled and generous max_tokens', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '好用的工具会融入你的工作流。' } }],
        }),
        { status: 200 },
      ),
    );

    const res = await testAIConnection(deepseekCfg);
    expect(res.ok).toBe(true);
    expect(res.model).toBe('deepseek-flash');
    expect(res.sample).toBe('好用的工具会融入你的工作流。');

    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(body.max_tokens).toBeGreaterThanOrEqual(256);
  });

  it('reports clear diagnostic when reasoning model exhausts max_tokens leaving empty content', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'length',
              message: {
                content: '',
                reasoning_content: 'Let me think about how to translate this sentence...',
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const res = await testAIConnection(deepseekCfg);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('思考过程耗尽了输出上限');
  });
});
