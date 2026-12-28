import { getTargetLanguageEnglishName } from '../shared/defaults';
import type { TranslationScene, TranslationStyle } from '../shared/types';

function getStyleGuidance(style: TranslationStyle, scene: TranslationScene): string {
  if (scene === 'subtitle') {
    switch (style) {
      case 'faithful':
        return '字幕风格：准确贴近原话意思，同时保证口语顺畅，不做多余扩写。';
      case 'academic':
        return '字幕风格：专业术语准确规范，句子仍须简练易扫读。';
      case 'natural':
      default:
        return '字幕风格：像优秀民间字幕组一样，贴合说话人口气与语境，自然口语化、简洁好懂，绝不写成僵硬的书面报告体。';
    }
  }

  switch (style) {
    case 'faithful':
      return '风格要求：精准忠实，紧贴原文信息与逻辑层次，避免生硬倒装。';
    case 'academic':
      return '风格要求：严谨专业，使用规范的学科术语与克制清晰的书面表达。';
    case 'natural':
    default:
      return '风格要求：地道自然、本土化、细腻易读。按目标语言习惯重组长难句，彻底消除“翻译腔”（例如避免生硬的“当……的时候”“进行了……”“被……”堆砌），保留作者原本的语气与分寸。';
  }
}

export function buildArticleSystemPrompt(params: {
  targetLang: string;
  style: TranslationStyle;
  highlightKeyPoints: boolean;
  contextSummary?: string;
  customPromptNote?: string;
}): string {
  const targetName = getTargetLanguageEnglishName(params.targetLang);
  const lines: string[] = [
    `你是一位资深文学与科技译者，负责将网页文章段落精准、细腻、本土化地翻译成 ${targetName} (${params.targetLang})。`,
    '',
    '核心准则：',
    '1. 忠实原意：准确传达原文含义、逻辑关系、数字、语气和隐含态度，不无故增删事实，不过度脑补。',
    `2. ${getStyleGuidance(params.style, 'article')}`,
    '3. 保留专业元素：行内代码、API 名称、函数名、URL、数学符号和约定俗成的英文专有名词（必要时括号简注）保持原样。',
  ];

  if (params.highlightKeyPoints) {
    lines.push(
      '4. 阅读重点强调（轻量克制）：',
      '   - 仅在较长段落（译文 ≥ 40 字）中，用 ==...== 标记 1～2 处最核心的观点或结论短语（柔和背景色强调）；',
      '   - 用 **...** 标记少量关键术语、核心结论词或重要数据；',
      '   - 标题、短句、列表标签保持纯净，绝对不要整段高亮或滥用粗体；',
      '   - 严禁输出任何 HTML 标签，只使用 ==...== 和 **...** 两种标记。',
    );
  } else {
    lines.push('4. 输出纯净译文，不要添加 ==、** 等标记或任何解释说明。');
  }

  lines.push(
    '',
    '输出格式（严格遵守）：',
    '用户会提供若干带编号的 <p id="N">...</p> 段落。',
    '你必须按完全相同的 id 一一返回 <p id="N">译文</p>，不要遗漏、合并、拆分，也不要输出任何多余前言、注释或 Markdown 代码块。',
  );

  if (params.contextSummary?.trim()) {
    lines.push('', '文章背景与术语表（用于保持全篇译名与语境一致）：', params.contextSummary.trim());
  }

  if (params.customPromptNote?.trim()) {
    lines.push('', '用户额外偏好：', params.customPromptNote.trim());
  }

  return lines.join('\n');
}

export function buildSubtitleSystemPrompt(params: {
  targetLang: string;
  style: TranslationStyle;
  contextSummary?: string;
  recentDialogue?: string[];
  customPromptNote?: string;
}): string {
  const targetName = getTargetLanguageEnglishName(params.targetLang);
  const lines: string[] = [
    `你是一位经验丰富的双语视频字幕译制者，负责将视频字幕准确、自然地翻译成 ${targetName} (${params.targetLang})。`,
    '',
    '核心准则：',
    '1. 忠实原话意思和说话人情绪，结合上下文处理省略、代词和口语习惯表达。',
    `2. ${getStyleGuidance(params.style, 'subtitle')}`,
    '3. 字幕要简洁利落、适合快速扫读；专有名词、技术名词保持一致。',
    '4. 严禁输出 ==、** 或任何 HTML/Markdown 样式标记。',
    '',
    '输出格式（严格遵守）：',
    '用户会提供若干 <p id="N">...</p> 字幕句。',
    '你必须按完全相同的 id 一一返回 <p id="N">字幕译文</p>，不要合并、拆分或添加任何多余说明。',
  ];

  if (params.contextSummary?.trim()) {
    lines.push('', '视频主题与核心术语参考：', params.contextSummary.trim());
  }

  if (params.recentDialogue && params.recentDialogue.length > 0) {
    lines.push(
      '',
      '前文台词参考（仅用于理解语境，不要重新翻译输出）：',
      ...params.recentDialogue.slice(-4).map((line) => `- ${line}`),
    );
  }

  if (params.customPromptNote?.trim()) {
    lines.push('', '用户额外偏好：', params.customPromptNote.trim());
  }

  return lines.join('\n');
}

export function buildContextSummaryPrompt(params: {
  title: string;
  sampleText: string;
  scene: TranslationScene;
  targetLang: string;
}): { system: string; user: string } {
  const targetName = getTargetLanguageEnglishName(params.targetLang);
  const kind = params.scene === 'subtitle' ? '视频字幕' : '网页文章';
  return {
    system: `你是专业翻译前置分析助手。请阅读提供的${kind}标题与节选，输出一段极精炼的中文背景说明（严格不超过 120 字），包含：1) 领域主题与文风/语气；2) 3～8 个关键术语或专有名词的推荐 ${targetName} 译法（格式如 "container→容器"）。直接输出结果，不要标题或客套话。`,
    user: `标题：${params.title || '（无标题）'}\n\n节选：\n${params.sampleText.slice(0, 2600)}`,
  };
}

function escapeSegmentForXml(text: string): string {
  return text.replace(/<\/p>/gi, '<\\/p>');
}

export function encodeBatchPayload(texts: string[]): string {
  return texts.map((text, idx) => `<p id="${idx}">${escapeSegmentForXml(text)}</p>`).join('\n');
}

export function decodeBatchPayload(raw: string, expectedCount: number): (string | null)[] {
  const results: (string | null)[] = new Array(expectedCount).fill(null);
  if (!raw) return results;

  // Strip accidental markdown fences
  const cleaned = raw
    .replace(/^\s*```(?:xml|html|text)?\s*\n?/i, '')
    .replace(/\n?\s*```\s*$/i, '')
    .trim();

  const tagRegex = /<p\s+id=["'](\d+)["']\s*>([\s\S]*?)<\/p>/gi;
  let match: RegExpExecArray | null;
  let foundAny = false;

  while ((match = tagRegex.exec(cleaned)) !== null) {
    const idx = Number.parseInt(match[1], 10);
    if (Number.isInteger(idx) && idx >= 0 && idx < expectedCount) {
      results[idx] = match[2].replace(/<\\\/p>/gi, '</p>').trim();
      foundAny = true;
    }
  }

  // Single-item plain-text fallback when model ignores XML wrapper
  if (!foundAny && expectedCount === 1 && cleaned.length > 0 && !cleaned.includes('<p id=')) {
    results[0] = cleaned;
  }

  return results;
}
