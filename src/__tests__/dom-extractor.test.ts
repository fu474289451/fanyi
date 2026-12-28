// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  collectTranslatableElements,
  findMainContainer,
} from '../content/web/dom-extractor';
import {
  applyDisplayMode,
  removeTranslation,
  renderTranslatedContent,
} from '../content/web/renderer';
import { DEFAULT_CONFIG } from '../shared/defaults';

describe('web DOM extractor and safe renderer', () => {
  it('picks <article> and skips nav, footer, code, pre, video player, and Chinese text', () => {
    document.body.innerHTML = `
      <nav><ul><li><a href="/">Home page navigation link</a></li></ul></nav>
      <article>
        <h1>Building Minimal Reading Tools</h1>
        <p id="p1">Good software reduces cognitive load so readers stay focused on ideas that actually matter in daily work.</p>
        <p id="p-zh">这一段本来就是简体中文，不应该被重复送去翻译。</p>
        <pre><code>const message = "Do not translate code blocks";</code></pre>
        <div class="html5-video-player"><p>Player caption text should be ignored here.</p></div>
        <ul>
          <li id="li1">Design choices should favor calm typography and clear visual hierarchy over noisy chrome.</li>
        </ul>
      </article>
      <footer><p>Copyright notice in footer should be ignored by extractor.</p></footer>
    `;

    const container = findMainContainer(document);
    expect(container.tagName).toBe('ARTICLE');

    const blocks = collectTranslatableElements(document, 'zh-CN');
    const ids = blocks.map((el) => el.id || el.tagName);
    expect(ids).toContain('H1');
    expect(ids).toContain('p1');
    expect(ids).toContain('li1');
    expect(ids).not.toContain('p-zh');
    expect(blocks.some((el) => el.textContent?.includes('code blocks'))).toBe(false);
    expect(blocks.some((el) => el.textContent?.includes('Player caption'))).toBe(false);
    expect(blocks.some((el) => el.textContent?.includes('footer'))).toBe(false);
  });

  it('renders <mark> and <strong> safely without innerHTML and applies first-line indent only to paragraphs', () => {
    document.body.innerHTML = `
      <article>
        <h1 id="h">Title</h1>
        <p id="p">Original paragraph text for reading test.</p>
        <li id="li">Original list item text for reading test.</li>
      </article>
    `;

    const h = document.getElementById('h')!;
    const p = document.getElementById('p')!;
    const li = document.getElementById('li')!;

    renderTranslatedContent(
      p,
      '好的工具能够==显著降低认知负担==，让你保持 **专注阅读**。<img src=x onerror=alert(1)>',
      DEFAULT_CONFIG.web,
    );
    renderTranslatedContent(h, '标题不应缩进', DEFAULT_CONFIG.web);
    renderTranslatedContent(li, '列表项不应缩进', DEFAULT_CONFIG.web);

    const pBlock = p.querySelector<HTMLElement>('[data-qingyi-block="true"]')!;
    const hBlock = h.querySelector<HTMLElement>('[data-qingyi-block="true"]')!;
    const liBlock = li.querySelector<HTMLElement>('[data-qingyi-block="true"]')!;

    expect(pBlock.classList.contains('qingyi-indent')).toBe(true);
    expect(hBlock.classList.contains('qingyi-indent')).toBe(false);
    expect(liBlock.classList.contains('qingyi-indent')).toBe(false);

    expect(pBlock.querySelector('mark.qingyi-mark')?.textContent).toBe('显著降低认知负担');
    expect(pBlock.querySelector('strong.qingyi-bold')?.textContent).toBe('专注阅读');
    expect(pBlock.querySelector('img')).toBeNull();
    expect(pBlock.textContent).toContain('<img src=x onerror=alert(1)>');

    // Toggling firstLineIndent off removes qingyi-indent
    applyDisplayMode(p, { ...DEFAULT_CONFIG.web, firstLineIndent: false });
    expect(pBlock.classList.contains('qingyi-indent')).toBe(false);

    // Toggling translation-only hides original; removing restores exact original DOM
    applyDisplayMode(p, { ...DEFAULT_CONFIG.web, displayMode: 'translation-only' });
    expect(p.querySelector('.qingyi-orig-hidden')?.textContent).toBe('Original paragraph text for reading test.');

    removeTranslation(p);
    expect(p.querySelector('[data-qingyi-block]')).toBeNull();
    expect(p.querySelector('[data-qingyi-orig]')).toBeNull();
    expect(p.textContent).toBe('Original paragraph text for reading test.');
  });
});
