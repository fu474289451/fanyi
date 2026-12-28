export type EmphasisToken =
  | { type: 'text'; text: string }
  | { type: 'mark'; text: string }
  | { type: 'bold'; text: string };

/**
 * Parses lightweight emphasis markup produced by AI translation:
 * - ==key takeaway== -> background highlight
 * - **key term** -> bold emphasis
 * Unmatched delimiters remain literal text. Never interprets HTML.
 */
export function parseEmphasisMarkup(input: string): EmphasisToken[] {
  if (!input) return [];

  const tokens: EmphasisToken[] = [];
  let cursor = 0;

  const pushText = (text: string) => {
    if (!text) return;
    const last = tokens[tokens.length - 1];
    if (last && last.type === 'text') {
      last.text += text;
    } else {
      tokens.push({ type: 'text', text });
    }
  };

  while (cursor < input.length) {
    const nextMark = input.indexOf('==', cursor);
    const nextBold = input.indexOf('**', cursor);

    let nextIdx = -1;
    let kind: 'mark' | 'bold' | null = null;

    if (nextMark !== -1 && (nextBold === -1 || nextMark < nextBold)) {
      nextIdx = nextMark;
      kind = 'mark';
    } else if (nextBold !== -1) {
      nextIdx = nextBold;
      kind = 'bold';
    }

    if (nextIdx === -1 || !kind) {
      pushText(input.slice(cursor));
      break;
    }

    const delim = kind === 'mark' ? '==' : '**';
    const closeIdx = input.indexOf(delim, nextIdx + 2);

    if (closeIdx === -1) {
      // Unmatched opening delimiter: emit text up through delimiter and keep scanning
      pushText(input.slice(cursor, nextIdx + 2));
      cursor = nextIdx + 2;
      continue;
    }

    if (nextIdx > cursor) {
      pushText(input.slice(cursor, nextIdx));
    }

    const inner = input.slice(nextIdx + 2, closeIdx);
    if (!inner || !inner.trim()) {
      // Avoid empty or whitespace-only highlight tags
      pushText(delim + inner + delim);
    } else {
      tokens.push({ type: kind, text: inner });
    }

    cursor = closeIdx + 2;
  }

  return tokens;
}

export function stripEmphasisMarkup(input: string): string {
  if (!input) return '';
  return parseEmphasisMarkup(input)
    .map((t) => t.text)
    .join('');
}
