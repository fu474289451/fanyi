import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_CONFIG } from '../shared/defaults';
import type {
  DeepPartial,
  ExtensionState,
  PageStatusResponse,
  ProviderId,
  RuntimeMessage,
  SubtitleDisplayMode,
  SyncActionResponse,
  SyncableConfig,
  TranslationStyle,
  UsageSummaryResponse,
  WebDisplayMode,
} from '../shared/types';
import {
  formatBalance,
  formatCost,
  formatTokenCount,
  getCacheHitRate,
  isDeepSeekConfig,
} from '../shared/usage';

function sendBg<T>(msg: RuntimeMessage): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

function sendTab<T>(tabId: number, msg: RuntimeMessage): Promise<T> {
  return chrome.tabs.sendMessage(tabId, msg) as Promise<T>;
}

function isYouTubeWatchUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.hostname === 'www.youtube.com' && parsed.pathname.startsWith('/watch');
  } catch {
    return false;
  }
}

function isUnsupportedUrl(url?: string): boolean {
  if (!url) return true;
  return /^(chrome|edge|brave|about|chrome-extension|view-source):/i.test(url);
}

export default function App() {
  const [extState, setExtState] = useState<ExtensionState | null>(null);
  const [tabId, setTabId] = useState<number | null>(null);
  const [tabUrl, setTabUrl] = useState<string>('');
  const [pageStatus, setPageStatus] = useState<PageStatusResponse | null>(null);
  const [usageSummary, setUsageSummary] = useState<UsageSummaryResponse | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncTip, setSyncTip] = useState<string | null>(null);

  const isYT = isYouTubeWatchUrl(tabUrl);
  const unsupported = isUnsupportedUrl(tabUrl);

  const refreshBalance = useCallback(async (force: boolean) => {
    setBalanceLoading(true);
    try {
      const next = await sendBg<UsageSummaryResponse>({
        type: 'REFRESH_DEEPSEEK_BALANCE',
        force,
      });
      if (next?.ok) {
        setUsageSummary(next);
      }
    } catch {
      // ignore transient popup close/network errors
    } finally {
      setBalanceLoading(false);
    }
  }, []);

  const loadInitial = useCallback(async () => {
    const [state, summary] = await Promise.all([
      sendBg<ExtensionState>({ type: 'GET_STATE' }),
      sendBg<UsageSummaryResponse>({ type: 'GET_USAGE_SUMMARY' }).catch(() => null),
    ]);
    setExtState(state);
    if (summary?.ok) {
      setUsageSummary(summary);
    }

    if (isDeepSeekConfig(state.config.ai) && state.config.ai.apiKey.trim()) {
      void refreshBalance(false);
    }

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id !== undefined) {
      setTabId(tab.id);
      setTabUrl(tab.url || '');
      if (tab.url && !isUnsupportedUrl(tab.url)) {
        try {
          const status = await sendTab<PageStatusResponse>(tab.id, { type: 'GET_PAGE_STATUS' });
          if (status) setPageStatus(status);
        } catch {
          // Content script may not be ready on pre-existing tabs before reload
        }
      }
    }
  }, [refreshBalance]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (tabId === null || unsupported || !pageStatus?.active) return;
    const timer = setInterval(() => {
      sendTab<PageStatusResponse>(tabId, { type: 'GET_PAGE_STATUS' })
        .then((status) => {
          if (status) setPageStatus(status);
        })
        .catch(() => {});
      sendBg<UsageSummaryResponse>({ type: 'GET_USAGE_SUMMARY' })
        .then((summary) => {
          if (summary?.ok) setUsageSummary(summary);
        })
        .catch(() => {});
    }, 1500);
    return () => clearInterval(timer);
  }, [tabId, unsupported, pageStatus?.active]);

  const updateConfig = async (partial: DeepPartial<SyncableConfig>) => {
    const next = await sendBg<ExtensionState>({ type: 'UPDATE_CONFIG', partial });
    setExtState(next);
    return next;
  };

  const openOptions = (hash = '') => {
    const url = chrome.runtime.getURL(`options.html${hash}`);
    void chrome.tabs.create({ url });
    window.close();
  };

  const handleToggleWeb = async () => {
    if (tabId === null || unsupported) return;
    try {
      const next = await sendTab<PageStatusResponse>(tabId, { type: 'TOGGLE_PAGE_TRANSLATE' });
      setPageStatus(next);
    } catch {
      setPageStatus({ kind: 'web', active: false, lastError: '请刷新当前页面后再试' });
    }
  };

  const handleSetWebMode = async (mode: WebDisplayMode) => {
    await updateConfig({ web: { displayMode: mode } });
    if (tabId !== null && !unsupported) {
      sendTab<PageStatusResponse>(tabId, {
        type: 'SET_WEB_OPTIONS',
        web: { displayMode: mode },
      }).then(setPageStatus).catch(() => {});
    }
  };

  const handleToggleHighlight = async () => {
    if (!extState) return;
    const nextVal = !extState.config.web.highlightKeyPoints;
    await updateConfig({ web: { highlightKeyPoints: nextVal } });
    if (tabId !== null && !unsupported) {
      sendTab<PageStatusResponse>(tabId, {
        type: 'SET_WEB_OPTIONS',
        web: { highlightKeyPoints: nextVal },
      }).then(setPageStatus).catch(() => {});
    }
  };

  const handleToggleIndent = async () => {
    if (!extState) return;
    const nextVal = !extState.config.web.firstLineIndent;
    await updateConfig({ web: { firstLineIndent: nextVal } });
    if (tabId !== null && !unsupported) {
      sendTab<PageStatusResponse>(tabId, {
        type: 'SET_WEB_OPTIONS',
        web: { firstLineIndent: nextVal },
      }).then(setPageStatus).catch(() => {});
    }
  };

  const handleToggleYT = async () => {
    if (tabId === null) return;
    const nextEnabled = !(pageStatus?.active ?? extState?.config.youtube.enabledByDefault ?? true);
    try {
      const next = await sendTab<PageStatusResponse>(tabId, {
        type: 'YT_SET_ENABLED',
        enabled: nextEnabled,
      });
      setPageStatus(next);
    } catch {
      setPageStatus({ kind: 'youtube', active: false, lastError: '请刷新 YouTube 页面后再试' });
    }
  };

  const handleSetYTMode = async (mode: SubtitleDisplayMode) => {
    await updateConfig({ youtube: { displayMode: mode } });
    if (tabId !== null) {
      sendTab<PageStatusResponse>(tabId, {
        type: 'YT_UPDATE_OPTIONS',
        youtube: { displayMode: mode },
      }).then(setPageStatus).catch(() => {});
    }
  };

  const handleSwitchProvider = async (provider: ProviderId) => {
    if (isYT) {
      await updateConfig({ youtubeProvider: provider });
    } else {
      await updateConfig({ webProvider: provider });
    }
  };

  const handleStyleChange = async (style: TranslationStyle) => {
    await updateConfig({ style });
  };

  const handleSyncClick = async () => {
    const chromeEnabled = extState?.sync.chromeSyncEnabled ?? true;
    const driveConnected = extState?.sync.connected ?? false;
    if (!chromeEnabled && !driveConnected) {
      openOptions('#sync');
      return;
    }
    setSyncBusy(true);
    setSyncTip(null);
    try {
      let lastRes: SyncActionResponse | null = null;
      if (chromeEnabled) {
        lastRes = await sendBg<SyncActionResponse>({ type: 'CHROME_SYNC_NOW' });
        if (lastRes.state) setExtState(lastRes.state);
      }
      if (driveConnected) {
        const driveRes = await sendBg<SyncActionResponse>({ type: 'SYNC_NOW' });
        if (driveRes.state) setExtState(driveRes.state);
        if (!driveRes.ok || !lastRes) {
          lastRes = driveRes;
        }
      }
      if (lastRes?.ok) {
        setSyncTip(
          lastRes.action === 'pull'
            ? '已拉取云端'
            : lastRes.action === 'push'
              ? '已推送云端'
              : '已是最新',
        );
        setTimeout(() => setSyncTip(null), 2200);
      } else {
        setSyncTip('同步异常');
      }
    } finally {
      setSyncBusy(false);
    }
  };

  const config = extState?.config ?? DEFAULT_CONFIG;
  const sync = extState?.sync;
  const currentProvider: ProviderId = isYT ? config.youtubeProvider : config.webProvider;
  const hasApiKey = Boolean(config.ai.apiKey.trim()) || /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(config.ai.baseUrl);
  const chromeEnabled = sync?.chromeSyncEnabled ?? true;
  const driveConnected = sync?.connected ?? false;
  const syncError = Boolean(sync?.chromeSyncError || sync?.lastError);

  const syncClass = syncError
    ? 'text-btn error'
    : chromeEnabled || driveConnected
      ? 'text-btn connected'
      : 'text-btn';

  const syncLabel = syncBusy
    ? '同步中…'
    : syncTip
      ? syncTip
      : syncError
        ? '需重新同步'
        : driveConnected
          ? '已连网盘'
          : chromeEnabled
            ? '账号已同步'
            : '未开启同步';

  const syncTitle = driveConnected && sync?.userEmail
    ? `Google 网盘：${sync.userEmail}${chromeEnabled ? '（同时启用 Chrome 账号同步）' : ''}`
    : chromeEnabled
      ? '默认随 Chrome 登录的 Google 账号自动同步（点击立即同步）'
      : '前往开启配置同步';

  return (
    <div className="popup-shell">
      <header className="popup-header">
        <span className="brand-title">轻译</span>
        <div className="header-actions">
          <button
            type="button"
            className={syncClass}
            onClick={() => void handleSyncClick()}
            title={syncTitle}
          >
            {syncLabel}
          </button>
          <button
            type="button"
            className="text-btn"
            onClick={() => openOptions('')}
            title="打开完整设置"
          >
            设置
          </button>
        </div>
      </header>

      {/* Active Tab Controls */}
      <section className="card">
        <div className="section-label">
          <span>当前页面</span>
          <span className="scene-tag">
            {isYT ? 'YouTube 视频' : '网页文章'}
          </span>
        </div>

        {isYT ? (
          <>
            <button
              type="button"
              className={`primary-btn ${pageStatus?.active ? 'active' : ''}`}
              onClick={() => void handleToggleYT()}
            >
              <span>{pageStatus?.active ? '关闭双语字幕' : '开启双语字幕'}</span>
              <span className="kbd">{pageStatus?.active ? '运行中' : '已暂停'}</span>
            </button>

            <div className="segmented cols-3">
              {([
                ['bilingual', '双语'],
                ['translation-only', '仅译文'],
                ['original-only', '仅原文'],
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`seg-btn ${config.youtube.displayMode === mode ? 'active' : ''}`}
                  onClick={() => void handleSetYTMode(mode)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="status-line">
              <span>
                {pageStatus?.hasCaptions
                  ? `字幕进度：${pageStatus.translatedCues ?? 0} / ${pageStatus.totalCues ?? 0} 句`
                  : '等待视频加载字幕（请确保开启 CC）'}
              </span>
              {pageStatus?.captionLang && <span>{pageStatus.captionLang}</span>}
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              className={`primary-btn ${pageStatus?.active ? 'active' : ''}`}
              disabled={unsupported}
              onClick={() => void handleToggleWeb()}
            >
              <span>
                {unsupported
                  ? '此系统页面不支持翻译'
                  : pageStatus?.active
                    ? '恢复网页原文'
                    : '翻译当前网页'}
              </span>
              {!unsupported && <span className="kbd">Alt+T</span>}
            </button>

            <div className="segmented">
              <button
                type="button"
                className={`seg-btn ${config.web.displayMode === 'bilingual' ? 'active' : ''}`}
                onClick={() => void handleSetWebMode('bilingual')}
              >
                双语对照
              </button>
              <button
                type="button"
                className={`seg-btn ${config.web.displayMode === 'translation-only' ? 'active' : ''}`}
                onClick={() => void handleSetWebMode('translation-only')}
              >
                仅显示译文
              </button>
            </div>

            <div className="toggle-row">
              <button
                type="button"
                className={`chip-toggle ${config.web.highlightKeyPoints ? 'on' : ''}`}
                onClick={() => void handleToggleHighlight()}
                title="AI 模式下自动用柔和背景色与粗体强调重点"
              >
                <span>{config.web.highlightKeyPoints ? '✓' : '○'}</span>
                <span>重点高亮</span>
              </button>
              <button
                type="button"
                className={`chip-toggle ${config.web.firstLineIndent ? 'on' : ''}`}
                onClick={() => void handleToggleIndent()}
                title="正文段落开头空 2 个字（中文阅读习惯）"
              >
                <span>{config.web.firstLineIndent ? '✓' : '○'}</span>
                <span>首行缩进</span>
              </button>
            </div>

            {pageStatus?.active && (
              <div className="status-line">
                <span>
                  已译 {pageStatus.translatedCount ?? 0} / {pageStatus.totalCount ?? 0} 段
                </span>
                <span>悬停按 Alt 单段翻译</span>
              </div>
            )}
          </>
        )}

        {pageStatus?.lastError && (
          <div className="inline-error">{pageStatus.lastError}</div>
        )}
      </section>

      {/* Engine Switcher */}
      <section className="card">
        <div className="section-label">
          <span>{isYT ? '视频字幕引擎' : '网页阅读引擎'}</span>
          <button type="button" className="hint-link" onClick={() => openOptions('#engine')}>
            详细配置 →
          </button>
        </div>

        <div className="segmented">
          <button
            type="button"
            className={`seg-btn ${currentProvider === 'google-free' ? 'active' : ''}`}
            onClick={() => void handleSwitchProvider('google-free')}
          >
            Google 免费
          </button>
          <button
            type="button"
            className={`seg-btn ${currentProvider === 'openai-compat' ? 'active' : ''}`}
            onClick={() => void handleSwitchProvider('openai-compat')}
          >
            {config.ai.preset === 'deepseek' ? 'DeepSeek AI' : 'AI 接口'}
          </button>
        </div>

        {currentProvider === 'openai-compat' && !hasApiKey && (
          <div className="inline-notice">
            <span>尚未填写 API Key</span>
            <button type="button" className="hint-link" onClick={() => openOptions('#engine')}>
              去设置 →
            </button>
          </div>
        )}

        {currentProvider === 'openai-compat' && (
          <div className="segmented cols-3">
            {([
              ['natural', '地道自然'],
              ['faithful', '精准直译'],
              ['academic', '专业严谨'],
            ] as const).map(([style, label]) => (
              <button
                key={style}
                type="button"
                className={`seg-btn ${config.style === style ? 'active' : ''}`}
                onClick={() => void handleStyleChange(style)}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {(currentProvider === 'openai-compat' || (pageStatus?.sessionUsage?.requests ?? 0) > 0) && (() => {
          const isDS = isDeepSeekConfig(config.ai);
          const currency: 'CNY' | 'USD' = usageSummary?.balance?.currency === 'USD' ? 'USD' : 'CNY';
          const session = pageStatus?.sessionUsage;
          const sessionRequests = session?.requests ?? 0;
          const sessionCost = currency === 'USD' ? (session?.costUsd ?? 0) : (session?.costCny ?? 0);
          const sessionHitRate = session ? getCacheHitRate(session.promptCacheHitTokens, session.promptTokens) : 0;
          const hasTranslated =
            (pageStatus?.translatedCount ?? 0) > 0 || (pageStatus?.translatedCues ?? 0) > 0;
          const todayBucket = usageSummary?.today;
          const todayCost = currency === 'USD' ? (todayBucket?.costUsd ?? 0) : (todayBucket?.costCny ?? 0);
          const balance = usageSummary?.balance;

          return (
            <div className="usage-box">
              <div className="usage-row">
                <span className="usage-label">{isYT ? '本视频消耗' : '本页消耗'}</span>
                <span className="usage-right">
                  {sessionRequests > 0 ? (
                    <>
                      <span className="usage-val">
                        {session?.isDeepSeek || isDS
                          ? formatCost(sessionCost, currency)
                          : `${formatTokenCount(session?.totalTokens ?? 0)} tokens`}
                      </span>
                      {(session?.promptCacheHitTokens ?? 0) > 0 && (
                        <span className="usage-sub">缓存 {sessionHitRate}%</span>
                      )}
                    </>
                  ) : hasTranslated && currentProvider === 'openai-compat' ? (
                    <span className="usage-val">
                      {isDS ? `本地缓存 ${formatCost(0, currency)}` : '本地缓存 0'}
                    </span>
                  ) : (
                    <span className="usage-val">
                      {isDS ? formatCost(0, currency) : '0 tokens'}
                    </span>
                  )}
                </span>
              </div>

              <div className="usage-row">
                <span className="usage-sub">
                  今日{' '}
                  {isDS
                    ? formatCost(todayCost, currency)
                    : `${formatTokenCount(todayBucket?.totalTokens ?? 0)} tokens`}
                </span>
                {isDS && hasApiKey && (
                  <span className="usage-right">
                    <span
                      className="usage-sub"
                      title={
                        balance
                          ? `充值 ${formatBalance(balance.toppedUpBalance, balance.currency)} · 赠金 ${formatBalance(balance.grantedBalance, balance.currency)}`
                          : usageSummary?.balanceError ?? '点击刷新查询余额'
                      }
                    >
                      余额{' '}
                      {balance
                        ? formatBalance(balance.totalBalance, balance.currency)
                        : usageSummary?.balanceError
                          ? '查询失败'
                          : '--'}
                    </span>
                    <button
                      type="button"
                      className="mini-refresh"
                      disabled={balanceLoading}
                      onClick={() => void refreshBalance(true)}
                      title="刷新 DeepSeek 账户余额"
                    >
                      {balanceLoading ? '…' : '刷新'}
                    </button>
                  </span>
                )}
              </div>
            </div>
          );
        })()}
      </section>
    </div>
  );
}
