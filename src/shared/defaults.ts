import type { AIPreset, DeepPartial, LocalSyncState, SyncableConfig } from './types';

export const EXTENSION_ID_HINT = 'ddflaggglejfbheeaopfglcemhcndjhf';

export const TARGET_LANGUAGES = [
  { code: 'zh-CN', label: '简体中文', englishName: 'Simplified Chinese' },
  { code: 'zh-TW', label: '繁體中文', englishName: 'Traditional Chinese' },
  { code: 'en', label: 'English', englishName: 'English' },
  { code: 'ja', label: '日本語', englishName: 'Japanese' },
  { code: 'ko', label: '한국어', englishName: 'Korean' },
] as const;

export const AI_PRESETS: Record<
  AIPreset,
  { label: string; baseUrl: string; defaultModel: string; quickModels: string[] }
> = {
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-flash',
    quickModels: ['deepseek-flash', 'deepseek-v4-pro'],
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    quickModels: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4.1'],
  },
  custom: {
    label: '自定义兼容接口',
    baseUrl: '',
    defaultModel: '',
    quickModels: [],
  },
};

export const DEFAULT_CONFIG: SyncableConfig = {
  schemaVersion: 1,
  updatedAt: 0,
  targetLang: 'zh-CN',
  webProvider: 'google-free',
  youtubeProvider: 'google-free',
  ai: {
    preset: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-flash',
    customPromptNote: '',
  },
  style: 'natural',
  smartContext: true,
  web: {
    displayMode: 'bilingual',
    theme: 'highlight-card',
    highlightKeyPoints: true,
    highlightColor: 'amber',
    firstLineIndent: true,
    hoverTranslate: true,
    showFloatingButton: true,
    autoTranslateDomains: [],
    excludedDomains: [],
  },
  youtube: {
    enabledByDefault: true,
    displayMode: 'bilingual',
    order: 'translation-top',
    fontSize: 20,
    bgOpacity: 0.65,
    hoverPause: false,
  },
};

export const DEFAULT_LOCAL_SYNC_STATE: LocalSyncState = {
  chromeSyncEnabled: true,
  chromeSyncLastAt: null,
  chromeSyncBytes: 0,
  chromeSyncError: null,
  googleClientId: '',
  connected: false,
  userEmail: '',
  autoSync: true,
  encryptSync: false,
  syncPassphrase: '',
  driveFileId: '',
  lastSyncedAt: null,
  lastRemoteModifiedTime: null,
  lastError: null,
  accessToken: null,
  tokenExpiresAt: 0,
};

export function getTargetLanguageEnglishName(code: string): string {
  const found = TARGET_LANGUAGES.find((item) => item.code === code);
  return found ? found.englishName : code;
}

export function mergeConfig(
  partial?: DeepPartial<SyncableConfig> | null,
  base: SyncableConfig = DEFAULT_CONFIG,
): SyncableConfig {
  if (!partial || typeof partial !== 'object') {
    return {
      ...base,
      ai: { ...base.ai },
      web: {
        ...base.web,
        autoTranslateDomains: [...base.web.autoTranslateDomains],
        excludedDomains: [...base.web.excludedDomains],
      },
      youtube: { ...base.youtube },
    };
  }

  return {
    schemaVersion: 1,
    updatedAt: typeof partial.updatedAt === 'number' ? partial.updatedAt : base.updatedAt,
    targetLang: typeof partial.targetLang === 'string' && partial.targetLang.trim()
      ? partial.targetLang
      : base.targetLang,
    webProvider: partial.webProvider === 'openai-compat' || partial.webProvider === 'google-free'
      ? partial.webProvider
      : base.webProvider,
    youtubeProvider: partial.youtubeProvider === 'openai-compat' || partial.youtubeProvider === 'google-free'
      ? partial.youtubeProvider
      : base.youtubeProvider,
    ai: {
      preset: partial.ai?.preset === 'deepseek' || partial.ai?.preset === 'openai' || partial.ai?.preset === 'custom'
        ? partial.ai.preset
        : base.ai.preset,
      baseUrl: typeof partial.ai?.baseUrl === 'string' ? partial.ai.baseUrl : base.ai.baseUrl,
      apiKey: typeof partial.ai?.apiKey === 'string' ? partial.ai.apiKey : base.ai.apiKey,
      model: typeof partial.ai?.model === 'string' ? partial.ai.model : base.ai.model,
      customPromptNote: typeof partial.ai?.customPromptNote === 'string'
        ? partial.ai.customPromptNote
        : base.ai.customPromptNote,
    },
    style: partial.style === 'natural' || partial.style === 'faithful' || partial.style === 'academic'
      ? partial.style
      : base.style,
    smartContext: typeof partial.smartContext === 'boolean' ? partial.smartContext : base.smartContext,
    web: {
      displayMode: partial.web?.displayMode === 'bilingual' || partial.web?.displayMode === 'translation-only'
        ? partial.web.displayMode
        : base.web.displayMode,
      theme: partial.web?.theme === 'highlight-card' || partial.web?.theme === 'left-border' || partial.web?.theme === 'clean'
        ? partial.web.theme
        : base.web.theme,
      highlightKeyPoints: typeof partial.web?.highlightKeyPoints === 'boolean'
        ? partial.web.highlightKeyPoints
        : base.web.highlightKeyPoints,
      highlightColor: partial.web?.highlightColor === 'amber' || partial.web?.highlightColor === 'teal' || partial.web?.highlightColor === 'lavender'
        ? partial.web.highlightColor
        : base.web.highlightColor,
      firstLineIndent: typeof partial.web?.firstLineIndent === 'boolean'
        ? partial.web.firstLineIndent
        : base.web.firstLineIndent,
      hoverTranslate: typeof partial.web?.hoverTranslate === 'boolean'
        ? partial.web.hoverTranslate
        : base.web.hoverTranslate,
      showFloatingButton: typeof partial.web?.showFloatingButton === 'boolean'
        ? partial.web.showFloatingButton
        : base.web.showFloatingButton,
      autoTranslateDomains: Array.isArray(partial.web?.autoTranslateDomains)
        ? partial.web.autoTranslateDomains.filter((d): d is string => typeof d === 'string').map((d) => d.trim().toLowerCase()).filter(Boolean)
        : [...base.web.autoTranslateDomains],
      excludedDomains: Array.isArray(partial.web?.excludedDomains)
        ? partial.web.excludedDomains.filter((d): d is string => typeof d === 'string').map((d) => d.trim().toLowerCase()).filter(Boolean)
        : [...base.web.excludedDomains],
    },
    youtube: {
      enabledByDefault: typeof partial.youtube?.enabledByDefault === 'boolean'
        ? partial.youtube.enabledByDefault
        : base.youtube.enabledByDefault,
      displayMode: partial.youtube?.displayMode === 'bilingual'
        || partial.youtube?.displayMode === 'translation-only'
        || partial.youtube?.displayMode === 'original-only'
        ? partial.youtube.displayMode
        : base.youtube.displayMode,
      order: partial.youtube?.order === 'translation-top' || partial.youtube?.order === 'original-top'
        ? partial.youtube.order
        : base.youtube.order,
      fontSize: typeof partial.youtube?.fontSize === 'number' && Number.isFinite(partial.youtube.fontSize)
        ? Math.min(36, Math.max(12, Math.round(partial.youtube.fontSize)))
        : base.youtube.fontSize,
      bgOpacity: typeof partial.youtube?.bgOpacity === 'number' && Number.isFinite(partial.youtube.bgOpacity)
        ? Math.min(1, Math.max(0, partial.youtube.bgOpacity))
        : base.youtube.bgOpacity,
      hoverPause: typeof partial.youtube?.hoverPause === 'boolean'
        ? partial.youtube.hoverPause
        : base.youtube.hoverPause,
    },
  };
}

export function matchesDomainRule(hostname: string, patterns: string[]): boolean {
  const host = hostname.toLowerCase().trim();
  if (!host) return false;
  return patterns.some((raw) => {
    const p = raw.toLowerCase().trim().replace(/^\*\./, '');
    if (!p) return false;
    return host === p || host.endsWith('.' + p);
  });
}
