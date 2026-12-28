import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildChatCompletionsUrl,
  buildDeepSeekBalanceUrl,
  fetchDeepSeekBalance,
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

  it('normalizes chat completions URL and balance URL cleanly', () => {
    expect(buildChatCompletionsUrl('https://api.deepseek.com')).toBe(
      'https://api.deepseek.com/chat/completions',
    );
    expect(buildChatCompletionsUrl('https://api.deepseek.com/v1/')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(buildChatCompletionsUrl('https://example.com/v1/chat/completions')).toBe(
      'https://example.com/v1/chat/completions',
    );

    expect(buildDeepSeekBalanceUrl('https://api.deepseek.com')).toBe(
      'https://api.deepseek.com/user/balance',
    );
    expect(buildDeepSeekBalanceUrl('https://api.deepseek.com/v1/chat/completions')).toBe(
      'https://api.deepseek.com/user/balance',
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

  it('sends batch XML request with prev/next context and thinking disabled, and sums usage across retries', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '<p id="0">==第一句重点==</p>' } }],
            usage: {
              prompt_cache_hit_tokens: 400,
              prompt_cache_miss_tokens: 100,
              completion_tokens: 40,
              total_tokens: 540,
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '<p id="0">第二句补译</p>' } }],
            usage: {
              prompt_cache_hit_tokens: 380,
              prompt_cache_miss_tokens: 20,
              completion_tokens: 15,
              total_tokens: 415,
            },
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
      title: 'Test Article',
      contextSummary: '测试上下文',
      prevContext: ['Previous intro line.'],
      nextContext: ['Following note.'],
    });

    expect(out.translations).toEqual(['==第一句重点==', '第二句补译']);
    expect(out.usage).toEqual({
      promptCacheHitTokens: 780,
      promptCacheMissTokens: 120,
      completionTokens: 55,
      totalTokens: 955,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(firstBody.model).toBe('deepseek-flash');
    expect(firstBody.thinking).toEqual({ type: 'disabled' });
    expect(firstBody.messages[0].content).toContain('Test Article');
    expect(firstBody.messages[0].content).toContain('测试上下文');
    expect(firstBody.messages[1].content).toContain('<prev_context>');
    expect(firstBody.messages[1].content).toContain('<next_context>');
  });

  it('does not send DeepSeek thinking parameter to non-DeepSeek OpenAI endpoints', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '<p id="0">你好</p>' } }],
          usage: {
            prompt_tokens: 100,
            completion_tokens: 10,
            total_tokens: 110,
          },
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

    expect(out.translations).toEqual(['你好']);
    expect(out.usage.totalTokens).toBe(110);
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

  it('fetches DeepSeek account balance for CNY, USD, and reports auth errors', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            is_available: true,
            balance_infos: [
              {
                currency: 'CNY',
                total_balance: '110.00',
                granted_balance: '10.00',
                topped_up_balance: '100.00',
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            is_available: true,
            balance_infos: [
              {
                currency: 'USD',
                total_balance: '12.50',
                granted_balance: '2.50',
                topped_up_balance: '10.00',
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'Invalid key' } }), { status: 401 }),
      );

    const cny = await fetchDeepSeekBalance(deepseekCfg);
    expect(cny.currency).toBe('CNY');
    expect(cny.totalBalance).toBe('110.00');
    expect(cny.grantedBalance).toBe('10.00');
    expect(cny.toppedUpBalance).toBe('100.00');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.deepseek.com/user/balance');

    const usd = await fetchDeepSeekBalance(deepseekCfg);
    expect(usd.currency).toBe('USD');
    expect(usd.totalBalance).toBe('12.50');

    await expect(fetchDeepSeekBalance(deepseekCfg)).rejects.toThrow('API Key 无效或无权限');
  });
});
