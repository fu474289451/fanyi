import { DEFAULT_CONFIG, mergeConfig } from '../../shared/defaults';
import { shouldSkipTranslation } from '../../shared/language';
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
import { YouTubeOverlay } from './overlay';
import { mergeCaptionCues, parseYouTubeCaptions, type MergedCue } from './parser';

const EVENT_CAPTIONS = 'qingyi:yt-captions';
const EVENT_REQ_META = 'qingyi:yt-request-meta';
const EVENT_META = 'qingyi:yt-meta';
const EVENT_TRIGGER_CC = 'qingyi:yt-trigger-cc';
const BATCH_SIZE = 12;

interface CapturedCaptionDetail {
  videoId: string;
  lang: string;
  kind: string;
  isAutoTranslated: boolean;
  url: string;
  rawText: string;
}

interface VideoMeta {
  videoId: string;
  title: string;
  author: string;
  description: string;
}

let config: SyncableConfig = mergeConfig(DEFAULT_CONFIG);
let enabled = true;
let currentVideoId = '';
let currentCaptionLang = '';
let currentVideoMeta: VideoMeta = { videoId: '', title: '', author: '', description: '' };
let cues: MergedCue[] = [];
const translations = new Map<number, string>();
const inFlightIds = new Set<number>();
let contextSummary = '';
let contextReadyForVideo = '';
let workerRunning = false;
let lastError: string | null = null;
let mountTimer: ReturnType<typeof setInterval> | null = null;
let attachedVideo: HTMLVideoElement | null = null;
let rafPending = false;
let sessionToken = 0;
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

const overlay = new YouTubeOverlay(config.youtube, () => {
  void setEnabled(!enabled);
});

function sendMessage<T>(msg: RuntimeMessage): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

function getCurrentUrlVideoId(): string {
  if (!location.pathname.startsWith('/watch')) return '';
  return new URLSearchParams(location.search).get('v') || '';
}

function findActiveCue(timeMs: number): MergedCue | null {
  if (cues.length === 0) return null;
  let lo = 0;
  let hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cue = cues[mid];
    if (timeMs < cue.startMs) {
      hi = mid - 1;
    } else if (timeMs >= cue.endMs) {
      lo = mid + 1;
    } else {
      return cue;
    }
  }
  return null;
}

function refreshOverlayForCurrentTime(): void {
  if (!enabled || cues.length === 0) {
    overlay.hideCue();
    return;
  }
  const video = document.querySelector<HTMLVideoElement>('.html5-video-player video');
  if (!video) return;
  const timeMs = video.currentTime * 1000;
  const cue = findActiveCue(timeMs);
  if (!cue) {
    overlay.renderCue(null, null);
    return;
  }
  overlay.renderCue(cue, translations.get(cue.id) ?? null);
}

function scheduleOverlayRefresh(): void {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    refreshOverlayForCurrentTime();
  });
}

function attachVideoListeners(): void {
  const video = document.querySelector<HTMLVideoElement>('.html5-video-player video');
  if (!video || video === attachedVideo) return;
  attachedVideo = video;
  video.addEventListener('timeupdate', scheduleOverlayRefresh);
  video.addEventListener('seeked', () => {
    scheduleOverlayRefresh();
    if (enabled && cues.length > 0 && !workerRunning) {
      void runTranslationLoop(sessionToken);
    }
  });
  video.addEventListener('play', scheduleOverlayRefresh);
}

function pickNextBatch(currentTimeMs: number): MergedCue[] {
  const pending = cues.filter(
    (c) =>
      !translations.has(c.id) &&
      !inFlightIds.has(c.id) &&
      !shouldSkipTranslation(c.text, config.targetLang),
  );
  if (pending.length === 0) return [];

  // Prioritize cues at or immediately ahead of playback position
  let startIdx = pending.findIndex((c) => c.endMs >= currentTimeMs - 1000);
  if (startIdx === -1) startIdx = 0;
  return pending.slice(startIdx, startIdx + BATCH_SIZE);
}

async function ensureVideoContext(token: number): Promise<string> {
  if (!config.smartContext || config.youtubeProvider !== 'openai-compat') {
    return '';
  }
  if (!currentVideoId || contextReadyForVideo === currentVideoId) {
    return contextSummary;
  }
  if (cues.length === 0) return '';

  const sampledCues = cues.slice(0, 30);
  if (cues.length > 50) {
    const midStart = Math.floor(cues.length / 2) - 6;
    sampledCues.push(...cues.slice(midStart, midStart + 12));
  }
  const transcriptSample = sampledCues
    .map((c) => c.text)
    .join(' ')
    .slice(0, 2200);

  const metaParts: string[] = [];
  if (currentVideoMeta.author) metaParts.push(`频道：${currentVideoMeta.author}`);
  if (currentVideoMeta.description) metaParts.push(`简介：${currentVideoMeta.description}`);
  metaParts.push(`字幕节选：${transcriptSample}`);

  try {
    const resp = await sendMessage<SummarizeContextResponse>({
      type: 'SUMMARIZE_CONTEXT',
      urlOrId: `yt:${currentVideoId}`,
      title: currentVideoMeta.title || document.title,
      sampleText: metaParts.join('\n\n').slice(0, 2800),
      scene: 'subtitle',
    });
    if (token !== sessionToken) return '';
    contextReadyForVideo = currentVideoId;
    contextSummary = resp?.ok ? resp.summary : '';
    if (resp?.ok && !resp.cached) {
      accumulateSessionUsage(resp);
    }
    return contextSummary;
  } catch {
    return '';
  }
}

async function runTranslationLoop(token: number): Promise<void> {
  if (workerRunning) return;
  workerRunning = true;

  try {
    if (config.youtube.displayMode === 'original-only') {
      return;
    }

    // Mark already-target-language cues as identity so we never request translation for them
    for (const cue of cues) {
      if (!translations.has(cue.id) && shouldSkipTranslation(cue.text, config.targetLang)) {
        translations.set(cue.id, cue.text);
      }
    }

    const summary = await ensureVideoContext(token);

    while (enabled && token === sessionToken) {
      const video = document.querySelector<HTMLVideoElement>('.html5-video-player video');
      const nowMs = (video?.currentTime ?? 0) * 1000;
      const batch = pickNextBatch(nowMs);
      if (batch.length === 0) break;

      const firstId = batch[0].id;
      const lastId = batch[batch.length - 1].id;
      const prevContext: string[] = [];
      for (let id = Math.max(0, firstId - 3); id < firstId; id++) {
        const prev = cues[id];
        if (prev) prevContext.push(prev.text);
      }
      const nextContext: string[] = [];
      for (let id = lastId + 1; id <= Math.min(cues.length - 1, lastId + 2); id++) {
        const next = cues[id];
        if (next) nextContext.push(next.text);
      }

      batch.forEach((c) => inFlightIds.add(c.id));

      const resp = await sendMessage<TranslateBatchResponse>({
        type: 'TRANSLATE_BATCH',
        texts: batch.map((c) => c.text),
        scene: 'subtitle',
        provider: config.youtubeProvider,
        title: currentVideoMeta.title || document.title,
        contextSummary: summary || undefined,
        prevContext,
        nextContext,
        highlightKeyPoints: false,
      });

      batch.forEach((c) => inFlightIds.delete(c.id));

      if (token !== sessionToken) break;

      if (!resp?.ok) {
        lastError = resp?.error || '字幕翻译失败';
        break;
      }

      lastError = null;
      accumulateSessionUsage(resp);
      for (let i = 0; i < batch.length; i++) {
        const out = resp.translations[i]?.trim();
        translations.set(batch[i].id, out || batch[i].text);
      }
      scheduleOverlayRefresh();
    }
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
  } finally {
    workerRunning = false;
  }
}

function resetVideoState(newVideoId: string): void {
  sessionToken++;
  currentVideoId = newVideoId;
  currentCaptionLang = '';
  cues = [];
  translations.clear();
  inFlightIds.clear();
  contextSummary = '';
  contextReadyForVideo = '';
  lastError = null;
  workerRunning = false;
  sessionUsage = emptySessionUsage(isDeepSeekConfig(config.ai));
  overlay.setState(enabled, false);

  if (newVideoId) {
    window.dispatchEvent(new CustomEvent(EVENT_REQ_META));
    if (enabled) {
      setTimeout(() => {
        if (currentVideoId === newVideoId && cues.length === 0 && enabled) {
          window.dispatchEvent(new CustomEvent(EVENT_TRIGGER_CC));
        }
      }, 900);
    }
  }
}

function handleCapturedCaptions(detail: CapturedCaptionDetail): void {
  const urlVid = getCurrentUrlVideoId();
  if (!urlVid) return;
  if (detail.videoId && detail.videoId !== urlVid) return;

  // Prefer original track over YouTube's auto-translated track when we already have cues
  if (detail.isAutoTranslated && cues.length > 0) return;

  const rawCues = parseYouTubeCaptions(detail.rawText);
  if (rawCues.length === 0) return;

  const merged = mergeCaptionCues(rawCues);
  if (merged.length === 0) return;

  // Skip redundant reload if identical caption track arrives again
  if (
    currentVideoId === urlVid &&
    currentCaptionLang === detail.lang &&
    cues.length === merged.length &&
    cues[0]?.text === merged[0]?.text
  ) {
    return;
  }

  sessionToken++;
  currentVideoId = urlVid;
  currentCaptionLang = detail.lang || 'unknown';
  cues = merged;
  translations.clear();
  inFlightIds.clear();
  contextSummary = '';
  contextReadyForVideo = '';
  lastError = null;
  workerRunning = false;
  sessionUsage = emptySessionUsage(isDeepSeekConfig(config.ai));

  overlay.mount();
  overlay.setState(enabled, true);
  attachVideoListeners();
  scheduleOverlayRefresh();

  if (enabled) {
    void runTranslationLoop(sessionToken);
  }
}

async function setEnabled(next: boolean): Promise<PageStatusResponse> {
  enabled = next;
  overlay.mount();
  overlay.setState(enabled, cues.length > 0);
  if (enabled) {
    if (cues.length === 0 && getCurrentUrlVideoId()) {
      window.dispatchEvent(new CustomEvent(EVENT_TRIGGER_CC));
    } else if (cues.length > 0) {
      scheduleOverlayRefresh();
      void runTranslationLoop(sessionToken);
    }
  }
  return getStatus();
}

function getStatus(): PageStatusResponse {
  return {
    kind: 'youtube',
    active: enabled,
    hasCaptions: cues.length > 0,
    captionLang: currentCaptionLang || undefined,
    translatedCues: translations.size,
    totalCues: cues.length,
    provider: config.youtubeProvider,
    lastError,
    sessionUsage,
  };
}

function startPlayerWatchdog(): void {
  if (mountTimer) return;
  mountTimer = setInterval(() => {
    const vid = getCurrentUrlVideoId();
    if (vid && vid !== currentVideoId) {
      resetVideoState(vid);
    }
    if (location.pathname.startsWith('/watch')) {
      overlay.mount();
      attachVideoListeners();
    } else if (cues.length > 0) {
      resetVideoState('');
      overlay.destroy();
    }
  }, 1000);
}

async function init(): Promise<void> {
  try {
    const state = await sendMessage<{ config: SyncableConfig }>({ type: 'GET_STATE' });
    if (state?.config) {
      config = mergeConfig(state.config);
      enabled = config.youtube.enabledByDefault;
      overlay.updateConfig(config.youtube);
    }
  } catch {
    // Use defaults
  }

  window.addEventListener(EVENT_CAPTIONS, (ev) => {
    const custom = ev as CustomEvent<CapturedCaptionDetail>;
    if (custom?.detail) handleCapturedCaptions(custom.detail);
  });

  window.addEventListener(EVENT_META, (ev) => {
    const custom = ev as CustomEvent<VideoMeta>;
    if (custom?.detail) currentVideoMeta = custom.detail;
  });

  window.addEventListener('yt-navigate-finish', () => {
    const vid = getCurrentUrlVideoId();
    if (vid !== currentVideoId) {
      resetVideoState(vid);
    }
    if (vid) {
      overlay.mount();
      attachVideoListeners();
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.qingyi_config) return;
    const prevProvider = config.youtubeProvider;
    const prevLang = config.targetLang;
    const prevStyle = config.style;
    config = mergeConfig(changes.qingyi_config.newValue as SyncableConfig);
    overlay.updateConfig(config.youtube);
    scheduleOverlayRefresh();

    if (
      enabled &&
      cues.length > 0 &&
      (prevProvider !== config.youtubeProvider ||
        prevLang !== config.targetLang ||
        prevStyle !== config.style)
    ) {
      sessionToken++;
      translations.clear();
      inFlightIds.clear();
      contextReadyForVideo = '';
      contextSummary = '';
      workerRunning = false;
      void runTranslationLoop(sessionToken);
    } else if (enabled && cues.length > 0 && config.youtube.displayMode !== 'original-only') {
      void runTranslationLoop(sessionToken);
    }
  });

  chrome.runtime.onMessage.addListener((msg: RuntimeMessage, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false;
    if (msg.type === 'YT_SET_ENABLED') {
      void setEnabled(msg.enabled).then(sendResponse);
      return true;
    }
    if (msg.type === 'YT_UPDATE_OPTIONS') {
      config = mergeConfig({ youtube: { ...config.youtube, ...msg.youtube } }, config);
      overlay.updateConfig(config.youtube);
      scheduleOverlayRefresh();
      sendResponse(getStatus());
      return true;
    }
    if (msg.type === 'GET_PAGE_STATUS') {
      sendResponse(getStatus());
      return true;
    }
    return false;
  });

  const initialVid = getCurrentUrlVideoId();
  if (initialVid) {
    resetVideoState(initialVid);
    overlay.mount();
    attachVideoListeners();
  }
  startPlayerWatchdog();
}

void init();
