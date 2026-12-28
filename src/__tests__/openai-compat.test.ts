import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildChatCompletionsUrl,
  testAIConnection,
  translateWithOpenAICompat,
} from '../providers/openai-compat';
import type { OpenAICompatConfig } from '../shared/types';

const deepseekCfg: OpenAICompatConfig = {
  preset: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1/',
  apiKey: 'sk-test-key',
  model: 'deepseek-flash',
  customPromptNote: '',
};

describe('OpenAI-compatible (DeepSeek) provider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes chat completions URL cleanly', () => {
    expect(buildChatCompletionsUrl('https://api.deepseek.com/v1/')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(buildChatCompletionsUrl('https://example.com/v1/chat/completions')).toBe(
      'https://example.com/v1/chat/completions',
    );
  });

  it('sends batch XML request and retries only missing IDs', async () => {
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
    expect(firstBody.messages[0].content).toContain('测试上下文');
  });

  it('tests AI connection and reports sample translation', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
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
  });
});
