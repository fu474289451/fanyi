import type { YouTubeConfig } from '../../shared/types';
import type { MergedCue } from './parser';

/**
 * Trusted-Types-safe YouTube bilingual subtitle overlay & player control button.
 * ZERO innerHTML usage anywhere in this module.
 */
export class YouTubeOverlay {
  private overlayEl: HTMLDivElement | null = null;
  private boxEl: HTMLDivElement | null = null;
  private lineTopEl: HTMLDivElement | null = null;
  private lineBotEl: HTMLDivElement | null = null;
  private controlBtn: HTMLButtonElement | null = null;
  private controlBadge: HTMLSpanElement | null = null;
  private playerEl: HTMLElement | null = null;
  private config: YouTubeConfig;
  private active = false;
  private hasCues = false;
  private wasPlayingBeforeHover = false;
  private onToggle: () => void;

  constructor(config: YouTubeConfig, onToggle: () => void) {
    this.config = config;
    this.onToggle = onToggle;
  }

  public updateConfig(config: YouTubeConfig): void {
    this.config = config;
    this.applyVisualStyles();
  }

  public setState(active: boolean, hasCues: boolean): void {
    this.active = active;
    this.hasCues = hasCues;
    this.syncPlayerClass();
    this.updateButtonVisual();
    if (!active || !hasCues) {
      this.hideCue();
    }
  }

  public mount(): boolean {
    const player = document.querySelector<HTMLElement>('.html5-video-player');
    if (!player) return false;

    if (this.playerEl !== player) {
      this.unmountOverlayOnly();
      this.playerEl = player;
    }

    if (!this.overlayEl || !this.overlayEl.isConnected) {
      const overlay = document.createElement('div');
      overlay.className = 'qingyi-yt-overlay';

      const box = document.createElement('div');
      box.className = 'qingyi-yt-box';
      box.style.display = 'none';

      const lineTop = document.createElement('div');
      lineTop.className = 'qingyi-yt-line';

      const lineBot = document.createElement('div');
      lineBot.className = 'qingyi-yt-line';

      box.appendChild(lineTop);
      box.appendChild(lineBot);
      overlay.appendChild(box);

      box.addEventListener('mouseenter', () => {
        if (!this.config.hoverPause || !this.active) return;
        const video = this.playerEl?.querySelector('video');
        if (video && !video.paused) {
          this.wasPlayingBeforeHover = true;
          video.pause();
        }
      });

      box.addEventListener('mouseleave', () => {
        if (!this.config.hoverPause || !this.wasPlayingBeforeHover) return;
        this.wasPlayingBeforeHover = false;
        const video = this.playerEl?.querySelector('video');
        if (video && video.paused) {
          void video.play().catch(() => {
            // ignore autoplay policies
          });
        }
      });

      player.appendChild(overlay);
      this.overlayEl = overlay;
      this.boxEl = box;
      this.lineTopEl = lineTop;
      this.lineBotEl = lineBot;
      this.applyVisualStyles();
    }

    this.mountControlButton();
    this.syncPlayerClass();
    return true;
  }

  private mountControlButton(): void {
    const controls = document.querySelector<HTMLElement>('.ytp-right-controls');
    if (!controls) return;
    if (this.controlBtn && this.controlBtn.isConnected) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ytp-button qingyi-yt-ctrl-btn';
    btn.title = '轻译双语字幕开关';
    btn.setAttribute('aria-label', '轻译双语字幕开关');

    const badge = document.createElement('span');
    badge.className = 'qingyi-yt-ctrl-badge';
    badge.textContent = '双';
    btn.appendChild(badge);

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onToggle();
    });

    const ccBtn = controls.querySelector('.ytp-subtitles-button');
    if (ccBtn && ccBtn.parentElement === controls) {
      controls.insertBefore(btn, ccBtn);
    } else {
      controls.insertBefore(btn, controls.firstChild);
    }

    this.controlBtn = btn;
    this.controlBadge = badge;
    this.updateButtonVisual();
  }

  private updateButtonVisual(): void {
    if (!this.controlBtn || !this.controlBadge) return;
    this.controlBtn.classList.toggle('qingyi-yt-ctrl-active', this.active);
    this.controlBtn.setAttribute('aria-pressed', this.active ? 'true' : 'false');
    this.controlBadge.textContent = this.active ? '双' : '译';
  }

  private syncPlayerClass(): void {
    if (!this.playerEl) return;
    const hideNative = this.active && this.hasCues;
    this.playerEl.classList.toggle('qingyi-yt-hide-native', hideNative);
  }

  private applyVisualStyles(): void {
    if (!this.boxEl) return;
    const fs = Math.min(36, Math.max(12, this.config.fontSize));
    const alpha = Math.min(1, Math.max(0, this.config.bgOpacity));
    this.boxEl.style.fontSize = `${fs}px`;
    this.boxEl.style.backgroundColor = `rgba(10, 14, 22, ${alpha})`;
  }

  public renderCue(cue: MergedCue | null, translation: string | null): void {
    if (!this.boxEl || !this.lineTopEl || !this.lineBotEl) return;
    if (!this.active || !cue) {
      this.hideCue();
      return;
    }

    const origText = cue.text;
    const transText = translation ?? '';
    const mode = this.config.displayMode;

    if (mode === 'original-only') {
      this.lineTopEl.className = 'qingyi-yt-line qingyi-yt-orig-primary';
      this.lineTopEl.textContent = origText;
      this.lineTopEl.style.display = 'block';
      this.lineBotEl.style.display = 'none';
      this.lineBotEl.textContent = '';
    } else if (mode === 'translation-only') {
      this.lineTopEl.className = 'qingyi-yt-line qingyi-yt-trans';
      this.lineTopEl.textContent = transText || origText;
      this.lineTopEl.style.display = 'block';
      this.lineBotEl.style.display = 'none';
      this.lineBotEl.textContent = '';
    } else {
      // bilingual
      if (this.config.order === 'original-top') {
        this.lineTopEl.className = 'qingyi-yt-line qingyi-yt-orig';
        this.lineTopEl.textContent = origText;
        this.lineTopEl.style.display = 'block';

        this.lineBotEl.className = 'qingyi-yt-line qingyi-yt-trans';
        this.lineBotEl.textContent = transText || '…';
        this.lineBotEl.style.display = 'block';
      } else {
        this.lineTopEl.className = 'qingyi-yt-line qingyi-yt-trans';
        this.lineTopEl.textContent = transText || '…';
        this.lineTopEl.style.display = 'block';

        this.lineBotEl.className = 'qingyi-yt-line qingyi-yt-orig';
        this.lineBotEl.textContent = origText;
        this.lineBotEl.style.display = 'block';
      }
    }

    this.applyVisualStyles();
    this.boxEl.style.display = 'inline-flex';
  }

  public hideCue(): void {
    if (this.boxEl) {
      this.boxEl.style.display = 'none';
    }
  }

  private unmountOverlayOnly(): void {
    if (this.playerEl) {
      this.playerEl.classList.remove('qingyi-yt-hide-native');
    }
    this.overlayEl?.remove();
    this.overlayEl = null;
    this.boxEl = null;
    this.lineTopEl = null;
    this.lineBotEl = null;
  }

  public destroy(): void {
    this.unmountOverlayOnly();
    this.controlBtn?.remove();
    this.controlBtn = null;
    this.controlBadge = null;
    this.playerEl = null;
  }
}
