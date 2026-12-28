import { afterEach, describe, expect, it, vi } from 'vitest';
import { translateWithGoogleFree } from '../providers/google-free';

describe('Google free translate provider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('batches segments over POST and splits separator cleanly', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          [
            ['你好世界\n\n[[QY9X7]]\n\n', 'Hello world\n\n[[QY9X7]]\n\n'],
            ['保持简单', 'Keep it simple'],
          ],
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const out = await translateWithGoogleFree(['Hello world', 'Keep it simple'], 'zh-CN');
    expect(out).toEqual(['你好世界', '保持简单']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('tl=zh-CN');
    expect(init?.method).toBe('POST');
  });

  it('falls back to per-item translation when Google alters the delimiter', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify([[['被破坏的合并结果', 'merged']]]), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([[['第一句', 'One']]]), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([[['第二句', 'Two']]]), { status: 200 }),
      );

    const out = await translateWithGoogleFree(['One', 'Two'], 'zh-CN');
    expect(out).toEqual(['第一句', '第二句']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
