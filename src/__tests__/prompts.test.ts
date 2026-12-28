import { describe, expect, it } from 'vitest';
import {
  buildArticleSystemPrompt,
  buildSubtitleSystemPrompt,
  decodeBatchPayload,
  encodeBatchPayload,
} from '../providers/prompts';

describe('prompts and XML batch framing', () => {
  it('encodes and decodes indexed XML batch payloads safely', () => {
    const inputs = ['First paragraph.', 'Second with </p> literal tag.'];
    const encoded = encodeBatchPayload(inputs);
    expect(encoded).toContain('<p id="0">First paragraph.</p>');
    expect(encoded).toContain('<p id="1">Second with <\\/p> literal tag.</p>');

    const decoded = decodeBatchPayload(
      '```xml\n<p id="0">第一段。</p>\n<p id="1">第二段含 </p> 标签。</p>\n```'.replace(
        '</p> 标签。</p>',
        '<\\/p> 标签。</p>',
      ),
      2,
    );
    expect(decoded).toEqual(['第一段。', '第二段含 </p> 标签。']);
  });

  it('returns null for missing IDs so caller can retry individually', () => {
    const decoded = decodeBatchPayload('<p id="0">你好</p><p id="2">世界</p>', 3);
    expect(decoded).toEqual(['你好', null, '世界']);
  });

  it('supports plain-text fallback for single-item requests', () => {
    expect(decodeBatchPayload('你好，世界！', 1)).toEqual(['你好，世界！']);
  });

  it('includes highlight instructions and context only when requested', () => {
    const withHl = buildArticleSystemPrompt({
      targetLang: 'zh-CN',
      style: 'natural',
      highlightKeyPoints: true,
      contextSummary: '技术文章：container→容器',
    });
    expect(withHl).toContain('==...==');
    expect(withHl).toContain('**...**');
    expect(withHl).toContain('container→容器');

    const noHl = buildArticleSystemPrompt({
      targetLang: 'zh-CN',
      style: 'faithful',
      highlightKeyPoints: false,
    });
    expect(noHl).not.toContain('用 ==...== 标记');
    expect(noHl).toContain('精准忠实');
  });

  it('forbids emphasis markup in YouTube subtitle prompt and injects recent dialogue', () => {
    const prompt = buildSubtitleSystemPrompt({
      targetLang: 'zh-CN',
      style: 'natural',
      contextSummary: 'AI 工程播客',
      recentDialogue: ['Wait, what did you just ship?'],
    });
    expect(prompt).toContain('严禁输出 ==');
    expect(prompt).toContain('AI 工程播客');
    expect(prompt).toContain('Wait, what did you just ship?');
  });
});
