import { parseEmphasisMarkup, stripEmphasisMarkup } from '../../shared/markup';
import type { WebConfig } from '../../shared/types';

function parseRgb(color: string): [number, number, number, number] | null {
  const match = color.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i);
  if (!match) return null;
  return [
    Number.parseFloat(match[1]),
    Number.parseFloat(match[2]),
    Number.parseFloat(match[3]),
    match[4] !== undefined ? Number.parseFloat(match[4]) : 1,
  ];
}

export function isDarkBackground(el: HTMLElement): boolean {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return false;
  }
  let curr: HTMLElement | null = el;
  while (curr) {
    const rgb = parseRgb(window.getComputedStyle(curr).backgroundColor || '');
    if (rgb && rgb[3] > 0.25) {
      const luminance = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
      return luminance < 0.45;
    }
    curr = curr.parentElement;
  }
  return false;
}

function getOrWrapOriginal(el: HTMLElement): HTMLElement {
  const existing = el.querySelector<HTMLElement>(':scope > span[data-qingyi-orig="true"]');
  if (existing) return existing;

  const wrapper = el.ownerDocument.createElement('span');
  wrapper.setAttribute('data-qingyi-orig', 'true');
  wrapper.className = 'qingyi-orig';

  const toMove: Node[] = [];
  for (const child of Array.from(el.childNodes)) {
    if (child instanceof HTMLElement && child.hasAttribute('data-qingyi-block')) {
      continue;
    }
    toMove.push(child);
  }
  for (const node of toMove) {
    wrapper.appendChild(node);
  }
  el.insertBefore(wrapper, el.firstChild);
  return wrapper;
}

function unwrapOriginal(el: HTMLElement): void {
  const wrapper = el.querySelector<HTMLElement>(':scope > span[data-qingyi-orig="true"]');
  if (!wrapper) return;
  while (wrapper.firstChild) {
    el.insertBefore(wrapper.firstChild, wrapper);
  }
  wrapper.remove();
}

export function getTranslationBlock(el: HTMLElement): HTMLElement | null {
  return el.querySelector<HTMLElement>(':scope > span[data-qingyi-block="true"]');
}

function createBlock(el: HTMLElement, web: WebConfig): HTMLElement {
  let block = getTranslationBlock(el);
  if (!block) {
    block = el.ownerDocument.createElement('span');
    block.setAttribute('data-qingyi-block', 'true');
    block.setAttribute('translate', 'no');
    el.appendChild(block);
  }
  applyBlockStyles(block, el, web);
  return block;
}

const INDENTABLE_TAGS = new Set(['P', 'BLOCKQUOTE', 'DIV']);

export function applyBlockStyles(block: HTMLElement, hostEl: HTMLElement, web: WebConfig): void {
  block.className = `qingyi-block qingyi-theme-${web.theme} qingyi-hl-${web.highlightColor}`;
  if (web.displayMode === 'translation-only') {
    block.classList.add('qingyi-solo');
  }
  if (web.firstLineIndent && INDENTABLE_TAGS.has(hostEl.tagName)) {
    block.classList.add('qingyi-indent');
  }
  if (isDarkBackground(hostEl)) {
    block.setAttribute('data-qingyi-dark', 'true');
  } else {
    block.removeAttribute('data-qingyi-dark');
  }
}

export function renderLoadingState(el: HTMLElement, web: WebConfig): void {
  const block = createBlock(el, web);
  block.classList.add('qingyi-loading');
  block.textContent = '翻译中…';
  applyDisplayMode(el, web);
}

export function renderErrorState(
  el: HTMLElement,
  errorMsg: string,
  web: WebConfig,
  onRetry: () => void,
): void {
  const block = createBlock(el, web);
  block.classList.add('qingyi-error');
  block.textContent = '';

  const textSpan = el.ownerDocument.createElement('span');
  textSpan.textContent = `翻译失败：${errorMsg.slice(0, 80)} `;
  block.appendChild(textSpan);

  const retryBtn = el.ownerDocument.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'qingyi-retry-btn';
  retryBtn.textContent = '重试';
  retryBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onRetry();
  });
  block.appendChild(retryBtn);
  applyDisplayMode(el, web);
}

/**
 * Safely renders translated text with ==highlight== (<mark>) and **bold** (<strong>)
 * using pure DOM nodes — zero innerHTML usage.
 */
export function renderTranslatedContent(
  el: HTMLElement,
  translatedText: string,
  web: WebConfig,
): void {
  const block = createBlock(el, web);
  block.classList.remove('qingyi-loading', 'qingyi-error');
  block.textContent = '';

  const doc = el.ownerDocument;
  if (!web.highlightKeyPoints) {
    block.textContent = stripEmphasisMarkup(translatedText);
  } else {
    const tokens = parseEmphasisMarkup(translatedText);
    for (const token of tokens) {
      if (token.type === 'mark') {
        const mark = doc.createElement('mark');
        mark.className = 'qingyi-mark';
        mark.textContent = token.text;
        block.appendChild(mark);
      } else if (token.type === 'bold') {
        const strong = doc.createElement('strong');
        strong.className = 'qingyi-bold';
        strong.textContent = token.text;
        block.appendChild(strong);
      } else {
        block.appendChild(doc.createTextNode(token.text));
      }
    }
  }

  applyDisplayMode(el, web);
}

export function applyDisplayMode(el: HTMLElement, web: WebConfig): void {
  const block = getTranslationBlock(el);
  if (!block) return;

  applyBlockStyles(block, el, web);

  if (web.displayMode === 'translation-only') {
    const orig = getOrWrapOriginal(el);
    orig.classList.add('qingyi-orig-hidden');
  } else {
    unwrapOriginal(el);
  }
}

export function removeTranslation(el: HTMLElement): void {
  unwrapOriginal(el);
  const block = getTranslationBlock(el);
  if (block) {
    block.remove();
  }
}
