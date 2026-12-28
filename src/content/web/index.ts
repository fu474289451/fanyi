import { DEFAULT_CONFIG, matchesDomainRule, mergeConfig } from '../../shared/defaults';
import type {
  PageStatusResponse,
  RuntimeMessage,
  SessionUsageInfo,
  SummarizeContextResponse,
  SyncableConfig,
  TokenUsage,
  TranslateBatchResponse,
} from '../../shared/types';
import { emptySessionUsage, isDeepSeekConfig } from '../../shared/usage';
import {
  collectTranslatableElements,
  extractArticleContextSample,
  extractCleanText,
  findNearestTranslatableBlock,
  getArticleTitle,
} from './dom-extractor';
import {
  applyDisplayMode,
  getTranslationBlock,
  removeTranslation,
  renderErrorState,
  renderLoadingState,
  renderTranslatedContent,
} from './renderer';

const MAX_BATCH_SIZE = 6;
const MAX_BATCH_CHARS = 1800;
const MAX_BATCH_CONCURRENCY = 2;
const NEIGHBOR_CLIP_CHARS = 240;

let config: SyncableConfig = mergeConfig(DEFAULT_CONFIG);
let pageActive = false;
let contextSummary = '';
let contextFetchedForUrl = '';
let contextPromise: Promise<string> | null = null;
let lastError: string | null = null;
let orderedBlocks: HTMLElement[] = [];
let sessionUsage: SessionUsageInfo = emptySessionUsage(false);

function accumulateSessionUsage(resp: {
  usage?: TokenUsage;
  costCny?: number;
  costUsd?: number;
  isDeepSeek?: boolean;
}): void {
  if (!resp.usage && resp.costCny === undefined && resp.costUsd === undefined) return;
  const promptTokens =
    (resp.usage?.promptCacheHitTokens ?? 0) + (resp.usage?.promptCacheMissTokens ?? 0);
  sessionUsage = {
    requests: sessionUsage.requests + 1,
    promptTokens: sessionUsage.promptTokens + promptTokens,
    promptCacheHitTokens: sessionUsage.promptCacheHitTokens + (resp.usage?.promptCacheHitTokens ?? 0),
    completionTokens: sessionUsage.completionTokens + (resp.usage?.completionTokens ?? 0),
    totalTokens: sessionUsage.totalTokens + (resp.usage?.totalTokens ?? 0),
    costCny: sessionUsage.costCny + (resp.costCny ?? 0),
    costUsd: sessionUsage.costUsd + (resp.costUsd ?? 0),
    isDeepSeek: Boolean(resp.isDeepSeek ?? sessionUsage.isDeepSeek),
  };
}

const translatedMap = new Map<HTMLElement, string>();
const inFlightSet = new Set<HTMLElement>();
const pendingQueue: HTMLElement[] = [];
const queuedSet = new Set<HTMLElement>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushRunning = false;

let intersectionObserver: IntersectionObserver | null = null;
let mutationObserver: MutationObserver | null = null;
let fabButton: HTMLButtonElement | null = null;

// Track hovered element for single-paragraph Alt tap
let hoveredTarget: EventTarget | null = null;
let altPressedAlone = false;

function isYouTubeWatchPage(): boolean {
  return location.hostname === 'www.youtube.com' || location.hostname === 'm.youtube.com';
}

function sendMessage<T>(msg: RuntimeMessage): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

async function ensureContextSummary(): Promise<string> {
  if (!config.smartContext || config.webProvider !== 'openai-compat') {
    return '';
  }
  const currentUrl = location.href.split('#')[0];
  if (contextFetchedForUrl === currentUrl) {
    return contextSummary;
  }
  if (contextPromise) {
    return contextPromise;
  }

  const sample = extractArticleContextSample(document);
  if (sample.sampleText.length < 100) {
    contextFetchedForUrl = currentUrl;
    return '';
  }

  contextPromise = (async () => {
    try {
      const resp = await sendMessage<SummarizeContextResponse>({
        type: 'SUMMARIZE_CONTEXT',
        urlOrId: currentUrl,
        title: sample.title,
        sampleText: sample.sampleText,
        scene: 'article',
      });
      contextFetchedForUrl = currentUrl;
      contextSummary = resp?.ok ? resp.summary : '';
      if (resp?.ok && !resp.cached) {
        accumulateSessionUsage(resp);
      }
      return contextSummary;
    } catch {
      return '';
    } finally {
      contextPromise = null;
    }
  })();

  return contextPromise;
}

function scheduleFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushQueue();
  }, 80);
}

function enqueueElement(el: HTMLElement): void {
  if (translatedMap.has(el) || inFlightSet.has(el) || queuedSet.has(el)) return;
  queuedSet.add(el);
  pendingQueue.push(el);
  scheduleFlush();
}

function clipText(raw: string): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  return clean.length > NEIGHBOR_CLIP_CHARS ? clean.slice(0, NEIGHBOR_CLIP_CHARS) + '…' : clean;
}

function getNeighborContext(elements: HTMLElement[]): {
  prevContext: string[];
  nextContext: string[];
} {
  if (elements.length === 0) return { prevContext: [], nextContext: [] };
  if (orderedBlocks.length === 0) {
    orderedBlocks = collectTranslatableElements(document, config.targetLang);
  }

  let firstIdx = -1;
  let lastIdx = -1;
  for (const el of elements) {
    const idx = orderedBlocks.indexOf(el);
    if (idx === -1) continue;
    if (firstIdx === -1 || idx < firstIdx) firstIdx = idx;
    if (idx > lastIdx) lastIdx = idx;
  }

  if (firstIdx === -1) {
    return { prevContext: [], nextContext: [] };
  }

  const prevContext: string[] = [];
  for (let i = Math.max(0, firstIdx - 2); i < firstIdx; i++) {
    const t = clipText(extractCleanText(orderedBlocks[i]));
    if (t) prevContext.push(t);
  }

  const nextContext: string[] = [];
  if (lastIdx + 1 < orderedBlocks.length) {
    const t = clipText(extractCleanText(orderedBlocks[lastIdx + 1]));
    if (t) nextContext.push(t);
  }

  return { prevContext, nextContext };
}

async function translateGroup(elements: HTMLElement[], summaryOverride?: string): Promise<void> {
  const validEls: HTMLElement[] = [];
  const texts: string[] = [];

  for (const el of elements) {
    if (!el.isConnected) continue;
    const text = extractCleanText(el);
    if (!text) continue;
    validEls.push(el);
    texts.push(text);
    inFlightSet.add(el);
    renderLoadingState(el, config.web);
  }

  if (validEls.length === 0) return;

  const summary = summaryOverride !== undefined ? summaryOverride : await ensureContextSummary();
  const { prevContext, nextContext } = getNeighborContext(validEls);
  const title = getArticleTitle(document);

  try {
    const resp = await sendMessage<TranslateBatchResponse>({
      type: 'TRANSLATE_BATCH',
      texts,
      scene: 'article',
      provider: config.webProvider,
      title: title || undefined,
      contextSummary: summary || undefined,
      prevContext,
      nextContext,
      highlightKeyPoints: config.web.highlightKeyPoints,
    });

    if (!resp?.ok) {
      const errMsg = resp?.error || '请求失败';
      lastError = errMsg;
      for (const el of validEls) {
        inFlightSet.delete(el);
        renderErrorState(el, errMsg, config.web, () => {
          removeTranslation(el);
          translatedMap.delete(el);
          enqueueElement(el);
        });
      }
      return;
    }

    lastError = null;
    accumulateSessionUsage(resp);
    for (let i = 0; i < validEls.length; i++) {
      const el = validEls[i];
      inFlightSet.delete(el);
      const result = resp.translations[i] ?? '';
      if (result.trim()) {
        translatedMap.set(el, result);
        renderTranslatedContent(el, result, config.web);
      } else {
        removeTranslation(el);
      }
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    lastError = errMsg;
    for (const el of validEls) {
      inFlightSet.delete(el);
      renderErrorState(el, errMsg, config.web, () => {
        removeTranslation(el);
        translatedMap.delete(el);
        enqueueElement(el);
      });
    }
  }
}

function takeNextBatch(): HTMLElement[] {
  const batch: HTMLElement[] = [];
  let batchChars = 0;

  while (pendingQueue.length > 0 && batch.length < MAX_BATCH_SIZE) {
    const el = pendingQueue.shift()!;
    queuedSet.delete(el);
    if (translatedMap.has(el) || inFlightSet.has(el) || !el.isConnected) continue;
    const len = extractCleanText(el).length;
    if (batch.length > 0 && batchChars + len > MAX_BATCH_CHARS) {
      pendingQueue.unshift(el);
      queuedSet.add(el);
      break;
    }
    batch.push(el);
    batchChars += len;
  }

  return batch;
}

async function flushQueue(): Promise<void> {
  if (flushRunning) return;
  flushRunning = true;

  try {
    // Wait once for Smart Context so concurrent batches share the exact same system prompt (KVCache hit)
    const summary = await ensureContextSummary();

    const worker = async () => {
      while (pendingQueue.length > 0) {
        const batch = takeNextBatch();
        if (batch.length === 0) break;
        await translateGroup(batch, summary);
      }
    };

    const workers = Array.from({ length: MAX_BATCH_CONCURRENCY }, () => worker());
    await Promise.all(workers);
  } finally {
    flushRunning = false;
    if (pendingQueue.length > 0) {
      scheduleFlush();
    }
  }
}

function observeElements(elements: HTMLElement[]): void {
  if (!intersectionObserver) {
    intersectionObserver = new IntersectionObserver(
      (entries) => {
        if (!pageActive) return;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const el = entry.target as HTMLElement;
            intersectionObserver?.unobserve(el);
            enqueueElement(el);
          }
        }
      },
      { rootMargin: '420px 0px' },
    );
  }

  for (const el of elements) {
    if (translatedMap.has(el) || inFlightSet.has(el) || queuedSet.has(el)) continue;
    intersectionObserver.observe(el);
  }
}

function startMutationObserver(): void {
  if (mutationObserver) return;
  let scanTimer: ReturnType<typeof setTimeout> | null = null;

  mutationObserver = new MutationObserver((mutations) => {
    if (!pageActive) return;
    const hasRelevant = mutations.some((m) =>
      Array.from(m.addedNodes).some(
        (n) => n instanceof HTMLElement && !n.hasAttribute('data-qingyi-block') && !n.classList.contains('qingyi-fab'),
      ),
    );
    if (!hasRelevant) return;
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      if (!pageActive) return;
      const els = collectTranslatableElements(document, config.targetLang);
      orderedBlocks = els;
      observeElements(els);
    }, 350);
  });

  mutationObserver.observe(document.body, { childList: true, subtree: true });
}

function stopObservers(): void {
  intersectionObserver?.disconnect();
  intersectionObserver = null;
  mutationObserver?.disconnect();
  mutationObserver = null;
  pendingQueue.length = 0;
  queuedSet.clear();
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}

function updateFabState(): void {
  if (!fabButton) return;
  if (!config.web.showFloatingButton || isYouTubeWatchPage()) {
    fabButton.style.display = 'none';
    return;
  }
  fabButton.style.display = 'inline-flex';
  fabButton.classList.toggle('qingyi-fab-active', pageActive);
  const label = fabButton.querySelector<HTMLSpanElement>('.qingyi-fab-label');
  if (label) {
    label.textContent = pageActive ? '原文' : '轻译';
  }
  fabButton.title = pageActive ? '恢复网页原文 (Alt+T)' : '双语翻译当前网页 (Alt+T)';
}

function ensureFab(): void {
  if (fabButton || isYouTubeWatchPage()) return;
  if (!document.body) return;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'qingyi-fab qingyi-root';
  btn.setAttribute('translate', 'no');

  const dot = document.createElement('span');
  dot.className = 'qingyi-fab-dot';
  btn.appendChild(dot);

  const label = document.createElement('span');
  label.className = 'qingyi-fab-label';
  label.textContent = '轻译';
  btn.appendChild(label);

  btn.addEventListener('click', () => {
    void togglePageTranslate();
  });

  document.body.appendChild(btn);
  fabButton = btn;
  updateFabState();
}

function activatePageTranslation(): void {
  pageActive = true;
  updateFabState();
  const els = collectTranslatableElements(document, config.targetLang);
  orderedBlocks = els;
  observeElements(els);
  startMutationObserver();
}

function deactivatePageTranslation(): void {
  pageActive = false;
  stopObservers();
  for (const el of Array.from(translatedMap.keys())) {
    removeTranslation(el);
  }
  for (const block of Array.from(document.querySelectorAll<HTMLElement>('[data-qingyi-block="true"]'))) {
    const parent = block.parentElement;
    if (parent) removeTranslation(parent);
    else block.remove();
  }
  translatedMap.clear();
  inFlightSet.clear();
  orderedBlocks = [];
  sessionUsage = emptySessionUsage(isDeepSeekConfig(config.ai));
  lastError = null;
  updateFabState();
}

async function togglePageTranslate(force?: boolean): Promise<PageStatusResponse> {
  const next = typeof force === 'boolean' ? force : !pageActive;
  if (next) {
    activatePageTranslation();
  } else {
    deactivatePageTranslation();
  }
  return getStatus();
}

function rerenderAllTranslated(): void {
  for (const [el, text] of translatedMap.entries()) {
    if (!el.isConnected) {
      translatedMap.delete(el);
      continue;
    }
    renderTranslatedContent(el, text, config.web);
  }
  for (const block of Array.from(document.querySelectorAll<HTMLElement>('[data-qingyi-block="true"]'))) {
    if (block.parentElement && !translatedMap.has(block.parentElement)) {
      applyDisplayMode(block.parentElement, config.web);
    }
  }
  updateFabState();
}

function getStatus(): PageStatusResponse {
  const totalCount = collectTranslatableElements(document, config.targetLang).length;
  return {
    kind: 'web',
    active: pageActive,
    translatedCount: translatedMap.size,
    totalCount,
    provider: config.webProvider,
    lastError,
    sessionUsage,
  };
}

function setupHoverAltTranslate(): void {
  document.addEventListener(
    'mousemove',
    (e) => {
      hoveredTarget = e.target;
    },
    { passive: true },
  );

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Alt' && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.repeat) {
      altPressedAlone = true;
    } else if (altPressedAlone) {
      altPressedAlone = false;
    }
  });

  document.addEventListener('keyup', (e) => {
    if (e.key !== 'Alt') {
      altPressedAlone = false;
      return;
    }
    if (!altPressedAlone || !config.web.hoverTranslate) {
      altPressedAlone = false;
      return;
    }
    altPressedAlone = false;

    const block = findNearestTranslatableBlock(hoveredTarget, config.targetLang);
    if (!block) return;

    if (getTranslationBlock(block)) {
      removeTranslation(block);
      translatedMap.delete(block);
    } else {
      void translateGroup([block]);
    }
  });
}

async function init(): Promise<void> {
  if (isYouTubeWatchPage() && location.pathname.startsWith('/watch')) {
    // YouTube subtitle script owns /watch pages; still allow floating disabled cleanly
  }

  try {
    const state = await sendMessage<{ config: SyncableConfig }>({ type: 'GET_STATE' });
    if (state?.config) {
      config = mergeConfig(state.config);
    }
  } catch {
    // Fallback to defaults if background isn't awake yet
  }

  ensureFab();
  setupHoverAltTranslate();

  const excluded = matchesDomainRule(location.hostname, config.web.excludedDomains);
  const autoOn =
    !isYouTubeWatchPage() &&
    !excluded &&
    matchesDomainRule(location.hostname, config.web.autoTranslateDomains);
  if (autoOn) {
    activatePageTranslation();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.qingyi_config) return;
    const prevProvider = config.webProvider;
    const prevHighlight = config.web.highlightKeyPoints;
    const prevLang = config.targetLang;
    config = mergeConfig(changes.qingyi_config.newValue as SyncableConfig);
    updateFabState();
    rerenderAllTranslated();

    // If user changed engine / highlight-markup generation / target language while active, refresh cleanly
    if (
      pageActive &&
      (prevProvider !== config.webProvider ||
        prevHighlight !== config.web.highlightKeyPoints ||
        prevLang !== config.targetLang)
    ) {
      deactivatePageTranslation();
      activatePageTranslation();
    }
  });

  chrome.runtime.onMessage.addListener((msg: RuntimeMessage, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false;
    if (msg.type === 'TOGGLE_PAGE_TRANSLATE') {
      void togglePageTranslate(msg.force).then(sendResponse);
      return true;
    }
    if (msg.type === 'SET_WEB_OPTIONS') {
      config = mergeConfig({ web: { ...config.web, ...msg.web } }, config);
      rerenderAllTranslated();
      sendResponse(getStatus());
      return true;
    }
    if (msg.type === 'GET_PAGE_STATUS') {
      sendResponse(getStatus());
      return true;
    }
    return false;
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void init(), { once: true });
} else {
  void init();
}
