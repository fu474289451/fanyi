import { describe, expect, it } from 'vitest';
import {
  CHROME_SYNC_KEYS,
  estimateSyncBytes,
  packConfigForChromeSync,
  reconcileChromeSync,
  unpackConfigFromChromeSync,
} from '../shared/chrome-sync';
import { DEFAULT_CONFIG, mergeConfig } from '../shared/defaults';

describe('Chrome account sync packing and reconciliation', () => {
  it('round-trips full config cleanly across the 4 sync keys', () => {
    const cfg = mergeConfig({
      updatedAt: 1700000000000,
      targetLang: 'zh-CN',
      webProvider: 'openai-compat',
      youtubeProvider: 'google-free',
      style: 'natural',
      smartContext: true,
      ai: {
        preset: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-sync-roundtrip-test',
        model: 'deepseek-flash',
        customPromptNote: '保持简洁自然',
      },
      web: {
        displayMode: 'bilingual',
        theme: 'highlight-card',
        highlightKeyPoints: true,
        highlightColor: 'teal',
        firstLineIndent: true,
        hoverTranslate: true,
        showFloatingButton: false,
        autoTranslateDomains: ['paulgraham.com', 'medium.com'],
        excludedDomains: ['localhost'],
      },
      youtube: {
        enabledByDefault: true,
        displayMode: 'bilingual',
        order: 'original-top',
        fontSize: 22,
        bgOpacity: 0.7,
        hoverPause: true,
      },
    });

    const packed = packConfigForChromeSync(cfg);
    expect(Object.keys(packed).sort()).toEqual([...CHROME_SYNC_KEYS].sort());

    const unpacked = unpackConfigFromChromeSync(packed);
    expect(unpacked).toEqual(cfg);
  });

  it('returns null when no remote config exists in chrome.storage.sync', () => {
    expect(unpackConfigFromChromeSync({})).toBeNull();
    expect(unpackConfigFromChromeSync({ qy_cfg_meta: { schemaVersion: 1, updatedAt: 1 } })).toBeNull();
  });

  it('keeps every packed sync item well under the 8,192-byte Chrome quota', () => {
    const packed = packConfigForChromeSync({
      ...mergeConfig(DEFAULT_CONFIG),
      updatedAt: Date.now(),
      ai: {
        preset: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-1234567890abcdef1234567890abcdef',
        model: 'deepseek-flash',
        customPromptNote: '请保持地道流畅的中文表达，术语统一。',
      },
    });

    for (const [key, value] of Object.entries(packed)) {
      expect(estimateSyncBytes({ [key]: value })).toBeLessThan(8192);
    }
    expect(estimateSyncBytes(packed)).toBeLessThan(4096);
  });

  it('reconciles push / pull / noop decisions accurately', () => {
    const base = mergeConfig(DEFAULT_CONFIG);
    const freshLocal = { ...base, updatedAt: 0 };
    const localOld = { ...base, updatedAt: 100 };
    const localNew = { ...base, updatedAt: 300 };
    const remoteMid = { ...base, updatedAt: 200 };

    expect(reconcileChromeSync(freshLocal, null)).toBe('noop');
    expect(reconcileChromeSync(localOld, null)).toBe('push');
    expect(reconcileChromeSync(freshLocal, remoteMid)).toBe('pull');
    expect(reconcileChromeSync(localOld, remoteMid)).toBe('pull');
    expect(reconcileChromeSync(localNew, remoteMid)).toBe('push');
    expect(reconcileChromeSync(remoteMid, remoteMid)).toBe('noop');
  });
});
