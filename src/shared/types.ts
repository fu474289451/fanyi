export type ProviderId = 'google-free' | 'openai-compat';
export type TranslationStyle = 'natural' | 'faithful' | 'academic';
export type WebDisplayMode = 'bilingual' | 'translation-only';
export type WebTheme = 'highlight-card' | 'left-border' | 'clean';
export type HighlightColor = 'amber' | 'teal' | 'lavender';
export type SubtitleDisplayMode = 'bilingual' | 'translation-only' | 'original-only';
export type SubtitleOrder = 'translation-top' | 'original-top';
export type TranslationScene = 'article' | 'subtitle';
export type AIPreset = 'deepseek' | 'openai' | 'custom';

export interface OpenAICompatConfig {
  preset: AIPreset;
  baseUrl: string;
  apiKey: string;
  model: string;
  customPromptNote: string;
}

export interface WebConfig {
  displayMode: WebDisplayMode;
  theme: WebTheme;
  highlightKeyPoints: boolean;
  highlightColor: HighlightColor;
  firstLineIndent: boolean;
  hoverTranslate: boolean;
  showFloatingButton: boolean;
  autoTranslateDomains: string[];
  excludedDomains: string[];
}

export interface YouTubeConfig {
  enabledByDefault: boolean;
  displayMode: SubtitleDisplayMode;
  order: SubtitleOrder;
  fontSize: number;
  bgOpacity: number;
  hoverPause: boolean;
}

export interface SyncableConfig {
  schemaVersion: 1;
  updatedAt: number;
  targetLang: string;
  webProvider: ProviderId;
  youtubeProvider: ProviderId;
  ai: OpenAICompatConfig;
  style: TranslationStyle;
  smartContext: boolean;
  web: WebConfig;
  youtube: YouTubeConfig;
}

export interface LocalSyncState {
  chromeSyncEnabled: boolean;
  chromeSyncLastAt: number | null;
  chromeSyncBytes: number;
  chromeSyncError: string | null;
  googleClientId: string;
  connected: boolean;
  userEmail: string;
  autoSync: boolean;
  encryptSync: boolean;
  syncPassphrase: string;
  driveFileId: string;
  lastSyncedAt: number | null;
  lastRemoteModifiedTime: string | null;
  lastError: string | null;
  accessToken: string | null;
  tokenExpiresAt: number;
}

export interface ExtensionState {
  config: SyncableConfig;
  sync: Omit<LocalSyncState, 'accessToken'>;
}

export interface EncryptedEnvelope {
  qingyiEncrypted: true;
  version: 1;
  alg: 'AES-GCM';
  kdf: 'PBKDF2';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

export interface TranslateBatchRequest {
  type: 'TRANSLATE_BATCH';
  texts: string[];
  scene: TranslationScene;
  targetLang?: string;
  provider?: ProviderId;
  title?: string;
  contextSummary?: string;
  prevContext?: string[];
  nextContext?: string[];
  highlightKeyPoints?: boolean;
  skipCache?: boolean;
}

export interface SummarizeContextRequest {
  type: 'SUMMARIZE_CONTEXT';
  urlOrId: string;
  title: string;
  sampleText: string;
  scene: TranslationScene;
  targetLang?: string;
}

export interface TestAIConnectionRequest {
  type: 'TEST_AI_CONNECTION';
  ai: OpenAICompatConfig;
}

export interface GetStateRequest {
  type: 'GET_STATE';
}

export interface UpdateConfigRequest {
  type: 'UPDATE_CONFIG';
  partial: DeepPartial<SyncableConfig>;
}

export interface UpdateSyncPrefsRequest {
  type: 'UPDATE_SYNC_PREFS';
  partial: Partial<
    Pick<
      LocalSyncState,
      'chromeSyncEnabled' | 'googleClientId' | 'autoSync' | 'encryptSync' | 'syncPassphrase'
    >
  >;
}

export interface ChromeSyncNowRequest {
  type: 'CHROME_SYNC_NOW';
}

export interface ChromeSyncPullRequest {
  type: 'CHROME_SYNC_PULL';
}

export interface ChromeSyncPushRequest {
  type: 'CHROME_SYNC_PUSH';
}

export interface SyncConnectRequest {
  type: 'SYNC_CONNECT';
  googleClientId?: string;
}

export interface SyncDisconnectRequest {
  type: 'SYNC_DISCONNECT';
}

export interface SyncNowRequest {
  type: 'SYNC_NOW';
}

export interface SyncPullRequest {
  type: 'SYNC_PULL';
}

export interface SyncPushRequest {
  type: 'SYNC_PUSH';
}

export interface ClearCacheRequest {
  type: 'CLEAR_CACHE';
}

export interface GetCacheStatsRequest {
  type: 'GET_CACHE_STATS';
}

export interface TogglePageTranslateRequest {
  type: 'TOGGLE_PAGE_TRANSLATE';
  force?: boolean;
}

export interface SetWebOptionsRequest {
  type: 'SET_WEB_OPTIONS';
  web: Partial<WebConfig>;
}

export interface GetPageStatusRequest {
  type: 'GET_PAGE_STATUS';
}

export interface YtSetEnabledRequest {
  type: 'YT_SET_ENABLED';
  enabled: boolean;
}

export interface YtUpdateOptionsRequest {
  type: 'YT_UPDATE_OPTIONS';
  youtube: Partial<YouTubeConfig>;
}

export interface TokenUsage {
  promptCacheHitTokens: number;
  promptCacheMissTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface UsageStatsBucket {
  requests: number;
  promptCacheHitTokens: number;
  promptCacheMissTokens: number;
  completionTokens: number;
  totalTokens: number;
  costCny: number;
  costUsd: number;
}

export interface DeepSeekBalanceInfo {
  isAvailable: boolean;
  currency: 'CNY' | 'USD';
  totalBalance: string;
  grantedBalance: string;
  toppedUpBalance: string;
  fetchedAt: number;
}

export interface SessionUsageInfo {
  requests: number;
  promptTokens: number;
  promptCacheHitTokens: number;
  completionTokens: number;
  totalTokens: number;
  costCny: number;
  costUsd: number;
  isDeepSeek: boolean;
}

export interface GetUsageSummaryRequest {
  type: 'GET_USAGE_SUMMARY';
}

export interface RefreshDeepSeekBalanceRequest {
  type: 'REFRESH_DEEPSEEK_BALANCE';
  ai?: OpenAICompatConfig;
  force?: boolean;
}

export interface ResetUsageStatsRequest {
  type: 'RESET_USAGE_STATS';
}

export type RuntimeMessage =
  | TranslateBatchRequest
  | SummarizeContextRequest
  | TestAIConnectionRequest
  | GetStateRequest
  | UpdateConfigRequest
  | UpdateSyncPrefsRequest
  | ChromeSyncNowRequest
  | ChromeSyncPullRequest
  | ChromeSyncPushRequest
  | SyncConnectRequest
  | SyncDisconnectRequest
  | SyncNowRequest
  | SyncPullRequest
  | SyncPushRequest
  | ClearCacheRequest
  | GetCacheStatsRequest
  | GetUsageSummaryRequest
  | RefreshDeepSeekBalanceRequest
  | ResetUsageStatsRequest
  | TogglePageTranslateRequest
  | SetWebOptionsRequest
  | GetPageStatusRequest
  | YtSetEnabledRequest
  | YtUpdateOptionsRequest;

export interface TranslateBatchResponse {
  ok: boolean;
  translations: string[];
  providerUsed: ProviderId;
  cacheHits: number;
  usage?: TokenUsage;
  costCny?: number;
  costUsd?: number;
  isDeepSeek?: boolean;
  error?: string;
}

export interface SummarizeContextResponse {
  ok: boolean;
  summary: string;
  cached?: boolean;
  usage?: TokenUsage;
  costCny?: number;
  costUsd?: number;
  isDeepSeek?: boolean;
  error?: string;
}

export interface TestAIConnectionResponse {
  ok: boolean;
  latencyMs: number;
  model: string;
  sample?: string;
  error?: string;
}

export interface SyncActionResponse {
  ok: boolean;
  action?: 'push' | 'pull' | 'noop' | 'connected' | 'disconnected';
  state?: ExtensionState;
  error?: string;
}

export interface CacheStatsResponse {
  ok: boolean;
  translations: number;
  contexts: number;
}

export interface UsageSummaryResponse {
  ok: boolean;
  todayDate: string;
  today: UsageStatsBucket;
  total: UsageStatsBucket;
  balance: DeepSeekBalanceInfo | null;
  balanceError: string | null;
  isPeakNow: boolean;
}

export interface PageStatusResponse {
  kind: 'web' | 'youtube';
  active: boolean;
  translatedCount?: number;
  totalCount?: number;
  hasCaptions?: boolean;
  captionLang?: string;
  translatedCues?: number;
  totalCues?: number;
  provider?: ProviderId;
  lastError?: string | null;
  sessionUsage?: SessionUsageInfo;
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
    ? U[]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};
