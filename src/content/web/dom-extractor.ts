import { shouldSkipTranslation } from '../../shared/language';

const EXCLUDED_SELECTOR = [
  'script',
  'style',
  'noscript',
  'iframe',
  'svg',
  'canvas',
  'code',
  'pre',
  'kbd',
  'samp',
  'var',
  'math',
  'textarea',
  'input',
  'select',
  'button',
  'nav',
  'footer',
  'aside',
  'header nav',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="contentinfo"]',
  '[aria-hidden="true"]',
  '[translate="no"]',
  '.notranslate',
  '.html5-video-player',
  '.qingyi-root',
  '.qingyi-block',
].join(',');

const CANDIDATE_TAGS = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, figcaption, td, th';
const NESTED_BLOCK_TAGS = new Set([
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'UL',
  'OL',
  'BLOCKQUOTE',
  'PRE',
  'TABLE',
  'ARTICLE',
  'SECTION',
]);

export function findMainContainer(doc: Document = document): HTMLElement {
  const selectors = [
    'article',
    'main',
    '[role="main"]',
    '.post-content',
    '.article-content',
    '.entry-content',
    '.markdown-body',
  ];

  let best: HTMLElement | null = null;
  let bestLen = 0;

  for (const sel of selectors) {
    const nodes = doc.querySelectorAll<HTMLElement>(sel);
    for (const el of nodes) {
      if (el.closest(EXCLUDED_SELECTOR)) continue;
      const len = (el.textContent || '').trim().length;
      if (len >= 200 && len > bestLen) {
        best = el;
        bestLen = len;
      }
    }
    if (best) return best;
  }

  return doc.body;
}

export function isExcludedElement(el: Element): boolean {
  if (el.closest(EXCLUDED_SELECTOR)) return true;
  if (el.hasAttribute('data-qingyi-block') || el.hasAttribute('data-qingyi-orig')) return true;
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  return false;
}

export function hasNestedTranslatableBlock(el: Element): boolean {
  for (const child of el.children) {
    if (NESTED_BLOCK_TAGS.has(child.tagName)) return true;
    if (child.children.length > 0 && hasNestedTranslatableBlock(child)) return true;
  }
  return false;
}

export function extractCleanText(el: Element): string {
  const parts: string[] = [];
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('.qingyi-block, script, style, noscript, [aria-hidden="true"]')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let current = walker.nextNode();
  while (current) {
    if (current.nodeValue) parts.push(current.nodeValue);
    current = walker.nextNode();
  }

  return parts.join('').replace(/\s+/g, ' ').trim();
}

export function isElementVisible(el: HTMLElement): boolean {
  if (el.hidden) return false;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
  }
  return true;
}

export function isTranslatableBlock(el: HTMLElement, targetLang: string): boolean {
  if (isExcludedElement(el)) return false;
  if (hasNestedTranslatableBlock(el)) return false;
  if (!isElementVisible(el)) return false;

  const text = extractCleanText(el);
  if (shouldSkipTranslation(text, targetLang)) return false;

  // Skip short nav-like link-only list items
  if (el.tagName === 'LI' && text.length < 24) {
    const links = el.querySelectorAll('a');
    if (links.length === 1 && (links[0].textContent || '').trim().length >= text.length - 2) {
      return false;
    }
  }

  return true;
}

export function collectTranslatableElements(
  root: ParentNode,
  targetLang: string,
): HTMLElement[] {
  const container =
    root instanceof Document ? findMainContainer(root) : (root as ParentNode);
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(CANDIDATE_TAGS));

  const selected: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();

  for (const el of candidates) {
    if (seen.has(el)) continue;
    if (!isTranslatableBlock(el, targetLang)) continue;
    // Ensure we don't pick a descendant of an already-selected element
    if (selected.some((parent) => parent.contains(el))) continue;
    seen.add(el);
    selected.push(el);
  }

  return selected;
}

export function findNearestTranslatableBlock(
  target: EventTarget | null,
  targetLang: string,
): HTMLElement | null {
  if (!(target instanceof Node)) return null;
  const el = target instanceof HTMLElement ? target : target.parentElement;
  if (!el) return null;
  const block = el.closest<HTMLElement>(CANDIDATE_TAGS);
  if (!block) return null;
  return isTranslatableBlock(block, targetLang) ? block : null;
}

export function getArticleTitle(doc: Document = document): string {
  return (
    doc.querySelector('article h1, main h1, h1')?.textContent ||
    doc.title ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractArticleContextSample(doc: Document = document): {
  title: string;
  sampleText: string;
} {
  const title = getArticleTitle(doc);

  const container = findMainContainer(doc);
  const blocks = collectTranslatableElements(container, 'en'); // extract regardless of target check
  const snippets: string[] = [];
  let total = 0;

  for (const el of blocks) {
    const t = extractCleanText(el);
    if (t.length < 30) continue;
    snippets.push(t);
    total += t.length;
    if (total >= 2600 || snippets.length >= 14) break;
  }

  return { title, sampleText: snippets.join('\n\n').slice(0, 2800) };
}
