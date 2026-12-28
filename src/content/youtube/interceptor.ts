/**
 * MAIN-world passive interceptor for YouTube /api/timedtext requests.
 * Because YouTube attaches Proof-of-Origin (pot) tokens to its own player requests,
 * observing those responses guarantees reliable caption retrieval without altering requests.
 */
(() => {
  const win = window as unknown as Record<string, unknown>;
  if (win.__qingyiYtInterceptorInstalled) return;
  win.__qingyiYtInterceptorInstalled = true;

  const EVENT_CAPTIONS = 'qingyi:yt-captions';
  const EVENT_REQ_META = 'qingyi:yt-request-meta';
  const EVENT_META = 'qingyi:yt-meta';
  const EVENT_TRIGGER_CC = 'qingyi:yt-trigger-cc';

  function isTimedTextUrl(rawUrl: string): boolean {
    return rawUrl.includes('/api/timedtext');
  }

  function extractCaptionDetail(rawUrl: string, bodyText: string) {
    if (!bodyText || !bodyText.trim()) return null;
    try {
      const parsed = new URL(rawUrl, location.origin);
      const videoId =
        parsed.searchParams.get('v') ||
        new URLSearchParams(location.search).get('v') ||
        '';
      const lang = parsed.searchParams.get('lang') || '';
      const kind = parsed.searchParams.get('kind') || '';
      const tlang = parsed.searchParams.get('tlang') || '';
      // Skip YouTube's own auto-translated target tracks if original exists (tlang is non-empty)
      return {
        videoId,
        lang,
        kind,
        isAutoTranslated: Boolean(tlang),
        url: parsed.toString(),
        rawText: bodyText,
      };
    } catch {
      return null;
    }
  }

  function emitCaptions(rawUrl: string, bodyText: string): void {
    const detail = extractCaptionDetail(rawUrl, bodyText);
    if (!detail) return;
    window.dispatchEvent(new CustomEvent(EVENT_CAPTIONS, { detail }));
  }

  // Patch window.fetch passively
  const origFetch = window.fetch.bind(window);
  window.fetch = async function patchedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const urlStr =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input?.url || '';

    const response = await origFetch(input, init);
    if (isTimedTextUrl(urlStr) && response.ok) {
      try {
        const clone = response.clone();
        void clone.text().then((text) => {
          emitCaptions(urlStr, text);
        }).catch(() => {
          // ignore read error
        });
      } catch {
        // ignore clone error
      }
    }
    return response;
  };

  // Patch XMLHttpRequest passively
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  const xhrUrlMap = new WeakMap<XMLHttpRequest, string>();

  XMLHttpRequest.prototype.open = function patchedOpen(
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    async?: boolean,
    username?: string | null,
    password?: string | null,
  ) {
    try {
      xhrUrlMap.set(this, typeof url === 'string' ? url : url.toString());
    } catch {
      // ignore
    }
    return origOpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
  };

  XMLHttpRequest.prototype.send = function patchedSend(
    this: XMLHttpRequest,
    body?: Document | XMLHttpRequestBodyInit | null,
  ) {
    const reqUrl = xhrUrlMap.get(this) || '';
    if (isTimedTextUrl(reqUrl)) {
      this.addEventListener(
        'load',
        () => {
          if (this.status < 200 || this.status >= 300) return;
          try {
            let text = '';
            if (!this.responseType || this.responseType === 'text') {
              text = this.responseText || '';
            } else if (this.responseType === 'json' && this.response) {
              text = JSON.stringify(this.response);
            }
            if (text) emitCaptions(reqUrl, text);
          } catch {
            // ignore response access errors
          }
        },
        { once: true },
      );
    }
    return origSend.call(this, body);
  };

  // Provide video metadata cleanly when requested by isolated content script
  function readVideoMeta() {
    const player = document.getElementById('movie_player') as
      | (HTMLElement & { getVideoData?: () => { video_id?: string; title?: string; author?: string } })
      | null;
    const videoData = typeof player?.getVideoData === 'function' ? player.getVideoData() : null;
    const initial = win.ytInitialPlayerResponse as
      | { videoDetails?: { videoId?: string; title?: string; author?: string; shortDescription?: string } }
      | undefined;

    const urlVideoId = new URLSearchParams(location.search).get('v') || '';
    const videoId = videoData?.video_id || urlVideoId || initial?.videoDetails?.videoId || '';
    const matchesInitial = initial?.videoDetails?.videoId === videoId;

    const title =
      videoData?.title ||
      (matchesInitial ? initial?.videoDetails?.title : '') ||
      document.querySelector('h1.ytd-watch-metadata')?.textContent?.trim() ||
      document.title.replace(/\s*-\s*YouTube$/, '').trim();

    const author =
      videoData?.author ||
      (matchesInitial ? initial?.videoDetails?.author : '') ||
      '';
    const description = matchesInitial ? (initial?.videoDetails?.shortDescription || '').slice(0, 800) : '';

    return { videoId, title, author, description };
  }

  window.addEventListener(EVENT_REQ_META, () => {
    window.dispatchEvent(new CustomEvent(EVENT_META, { detail: readVideoMeta() }));
  });

  // Trigger YouTube's own CC button / caption module so it fetches timedtext with a valid pot token
  window.addEventListener(EVENT_TRIGGER_CC, () => {
    const ccBtn = document.querySelector<HTMLButtonElement>('.ytp-subtitles-button');
    if (ccBtn && ccBtn.getAttribute('aria-pressed') === 'false') {
      ccBtn.click();
      return;
    }
    const player = document.getElementById('movie_player') as
      | (HTMLElement & {
          loadModule?: (name: string) => void;
          toggleSubtitlesOn?: () => void;
        })
      | null;
    if (typeof player?.loadModule === 'function') {
      try {
        player.loadModule('captions');
      } catch {
        // ignore
      }
    }
  });
})();
