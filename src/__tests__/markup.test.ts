import { describe, expect, it } from 'vitest';
import { parseEmphasisMarkup, stripEmphasisMarkup } from '../shared/markup';

describe('emphasis markup parser', () => {
  it('parses ==highlight== and **bold** tokens cleanly', () => {
    const tokens = parseEmphasisMarkup('保持 ==深度阅读== 与 **心流状态** 很重要。');
    expect(tokens).toEqual([
      { type: 'text', text: '保持 ' },
      { type: 'mark', text: '深度阅读' },
      { type: 'text', text: ' 与 ' },
      { type: 'bold', text: '心流状态' },
      { type: 'text', text: ' 很重要。' },
    ]);
  });

  it('preserves unmatched delimiters literally', () => {
    expect(parseEmphasisMarkup('a == b and **c')).toEqual([
      { type: 'text', text: 'a == b and **c' },
    ]);
  });

  it('does not interpret empty or whitespace-only tags', () => {
    expect(parseEmphasisMarkup('foo ==   == bar **** baz')).toEqual([
      { type: 'text', text: 'foo ==   == bar **** baz' },
    ]);
  });

  it('keeps HTML-like text strictly literal', () => {
    const raw = '==<img src=x onerror=alert(1)>== **<script>x</script>**';
    const tokens = parseEmphasisMarkup(raw);
    expect(tokens).toEqual([
      { type: 'mark', text: '<img src=x onerror=alert(1)>' },
      { type: 'text', text: ' ' },
      { type: 'bold', text: '<script>x</script>' },
    ]);
  });

  it('strips emphasis delimiters accurately', () => {
    expect(stripEmphasisMarkup('让 ==核心观点== 更突出，记住 **关键数据**。')).toBe(
      '让 核心观点 更突出，记住 关键数据。',
    );
  });
});
