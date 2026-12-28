import { describe, expect, it } from 'vitest';
import {
  buildArticleSystemPrompt,
  buildContextSummaryPrompt,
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
      '```xml\n<p id="0">第一段。</p>\n<p id="1">第二段含 <\\/p> 标签。</p>\n```',
      2,
    );
    expect(decoded).toEqual(['第一段。', '第二段含 </p> 标签。']);
  });

  it('wraps target segments with prev_context and next_context when provided', () => {
    const encoded = encodeBatchPayload(['Current paragraph.'], {
      prevContext: ['Previous <p id="9">line</p>.'],
      nextContext: ['Next paragraph.'],
    });
    expect(encoded).toContain('<prev_context>\nPrevious line.\n</prev_context>');
    expect(encoded).toContain('<translate>\n<p id="0">Current paragraph.</p>\n</translate>');
    expect(encoded).toContain('<next_context>\nNext paragraph.\n</next_context>');
  });

  it('returns null for missing IDs so caller can retry individually', () => {
    const decoded = decodeBatchPayload('<p id="0">你好</p><p id="2">世界</p>', 3);
    expect(decoded).toEqual(['你好', null, '世界']);
  });

  it('supports plain-text fallback for single-item requests', () => {
    expect(decodeBatchPayload('你好，世界！', 1)).toEqual(['你好，世界！']);
  });

  it('builds Read Frog #820-style article prompt with static context, priority, and highlight toggle', () => {
    const withHl = buildArticleSystemPrompt({
      targetLang: 'zh-CN',
      style: 'natural',
      highlightKeyPoints: true,
      title: 'Building Reliable Agents',
      contextSummary: '技术文章：container→容器；Agent→保留英文',
    });
    expect(withHl).toContain('冲突优先级');
    expect(withHl).toContain('翻译腔负面清单');
    expect(withHl).toContain('理解后重写');
    expect(withHl).toContain('==...==');
    expect(withHl).toContain('**...**');
    expect(withHl).toContain('Building Reliable Agents');
    expect(withHl).toContain('container→容器');
    expect(withHl).toContain('<prev_context>');

    const noHl = buildArticleSystemPrompt({
      targetLang: 'zh-CN',
      style: 'faithful',
      highlightKeyPoints: false,
    });
    expect(noHl).not.toContain('用 ==...== 标记');
    expect(noHl).toContain('精准忠实');
  });

  it('builds YouTube subtitle prompt forbidding emphasis markup and placing static title/summary', () => {
    const prompt = buildSubtitleSystemPrompt({
      targetLang: 'zh-CN',
      style: 'natural',
      title: 'AI Engineering Podcast #42',
      contextSummary: 'AI 工程播客；LLM→大模型',
    });
    expect(prompt).toContain('严禁输出 ==');
    expect(prompt).toContain('字幕组水准');
    expect(prompt).toContain('AI Engineering Podcast #42');
    expect(prompt).toContain('AI 工程播客');
    expect(prompt).toContain('<prev_context>');
  });

  it('builds concise context summary prompt capped at 180 chars with glossary', () => {
    const { system, user } = buildContextSummaryPrompt({
      title: 'Demo Article',
      sampleText: 'Agents rely on clean tool definitions and context windows.',
      scene: 'article',
      targetLang: 'zh-CN',
    });
    expect(system).toContain('180 字');
    expect(system).toContain('5～10 个');
    expect(user).toContain('Demo Article');
  });
});
