import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AI_PRESETS,
  DEFAULT_CONFIG,
  EXTENSION_ID_HINT,
  TARGET_LANGUAGES,
  mergeConfig,
} from '../shared/defaults';
import { parseEmphasisMarkup, stripEmphasisMarkup } from '../shared/markup';
import type {
  AIPreset,
  CacheStatsResponse,
  DeepPartial,
  ExtensionState,
  HighlightColor,
  LocalSyncState,
  ProviderId,
  RuntimeMessage,
  SyncActionResponse,
  SyncableConfig,
  TestAIConnectionResponse,
  TranslationStyle,
  UsageSummaryResponse,
  WebTheme,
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

const PREVIEW_ORIG =
  'Great tools rarely shout for your attention; instead, they quietly preserve context so you can read deeply and stay in flow across every tab.';
const PREVIEW_TRANS =
  '好用的工具从不大声刷存在感。它们只是悄悄帮你守住上下文，==让你在每个标签页里都能沉下心来深度阅读==，持续保持 **心流状态**。';

function formatDomainList(list: string[]): string {
  return list.join('\n');
}

function parseDomainList(raw: string): string[] {
  return raw
    .split(/[\n,;]+/)
    .map((s) => s.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
    .filter(Boolean);
}

function formatTime(ts: number | null): string {
  if (!ts) return '尚未同步';
  return new Date(ts).toLocaleString('zh-CN', {
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function App() {
  const [extState, setExtState] = useState<ExtensionState | null>(null);
  const [savedVisible, setSavedVisible] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [testingAI, setTestingAI] = useState(false);
  const [testResult, setTestResult] = useState<TestAIConnectionResponse | null>(null);
  const [usageSummary, setUsageSummary] = useState<UsageSummaryResponse | null>(null);
  const [balanceBusy, setBalanceBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [cacheStats, setCacheStats] = useState<{ translations: number; contexts: number }>({
    translations: 0,
    contexts: 0,
  });
  const [autoDomainsDraft, setAutoDomainsDraft] = useState('');
  const [excludedDomainsDraft, setExcludedDomainsDraft] = useState('');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const redirectUri = useMemo(() => {
    try {
      if (typeof chrome !== 'undefined' && chrome.identity?.getRedirectURL) {
        return chrome.identity.getRedirectURL();
      }
    } catch {
      // ignore outside extension runtime
    }
    return `https://${EXTENSION_ID_HINT}.chromiumapp.org/`;
  }, []);

  const refreshBalance = async (force: boolean, aiOverride?: SyncableConfig['ai']) => {
    setBalanceBusy(true);
    try {
      const next = await sendBg<UsageSummaryResponse>({
        type: 'REFRESH_DEEPSEEK_BALANCE',
        force,
        ai: aiOverride,
      });
      if (next?.ok) {
        setUsageSummary(next);
      }
    } finally {
      setBalanceBusy(false);
    }
  };

  useEffect(() => {
    void (async () => {
      const [state, stats, summary] = await Promise.all([
        sendBg<ExtensionState>({ type: 'GET_STATE' }),
        sendBg<CacheStatsResponse>({ type: 'GET_CACHE_STATS' }),
        sendBg<UsageSummaryResponse>({ type: 'GET_USAGE_SUMMARY' }).catch(() => null),
      ]);
      setExtState(state);
      setAutoDomainsDraft(formatDomainList(state.config.web.autoTranslateDomains));
      setExcludedDomainsDraft(formatDomainList(state.config.web.excludedDomains));
      if (stats?.ok) {
        setCacheStats({ translations: stats.translations, contexts: stats.contexts });
      }
      if (summary?.ok) {
        setUsageSummary(summary);
      }
      if (isDeepSeekConfig(state.config.ai) && state.config.ai.apiKey.trim()) {
        void refreshBalance(false, state.config.ai);
      }
    })();

    const onHash = () => {
      if (location.hash) {
        const target = document.getElementById(location.hash.slice(1));
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    setTimeout(onHash, 120);
  }, []);

  const flashSaved = () => {
    setSavedVisible(true);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => setSavedVisible(false), 1800);
  };

  const updateConfig = async (partial: DeepPartial<SyncableConfig>) => {
    const next = await sendBg<ExtensionState>({ type: 'UPDATE_CONFIG', partial });
    setExtState(next);
    flashSaved();
    return next;
  };

  const updateSyncPrefs = async (
    partial: Partial<
      Pick<
        LocalSyncState,
        'chromeSyncEnabled' | 'googleClientId' | 'autoSync' | 'encryptSync' | 'syncPassphrase'
      >
    >,
  ) => {
    const next = await sendBg<ExtensionState>({ type: 'UPDATE_SYNC_PREFS', partial });
    setExtState(next);
    flashSaved();
    return next;
  };

  const config = extState?.config ?? DEFAULT_CONFIG;
  const sync = extState?.sync;

  const handlePresetChange = (preset: AIPreset) => {
    const meta = AI_PRESETS[preset];
    void updateConfig({
      ai: {
        preset,
        baseUrl: preset === 'custom' ? config.ai.baseUrl : meta.baseUrl,
        model: preset === 'custom' ? config.ai.model : meta.defaultModel,
      },
    });
    setTestResult(null);
  };

  const handleTestAI = async () => {
    setTestingAI(true);
    setTestResult(null);
    try {
      const res = await sendBg<TestAIConnectionResponse>({
        type: 'TEST_AI_CONNECTION',
        ai: config.ai,
      });
      setTestResult(res);
      if (res.ok && isDeepSeekConfig(config.ai)) {
        void refreshBalance(true, config.ai);
      }
    } finally {
      setTestingAI(false);
    }
  };

  const handleResetUsage = async () => {
    const res = await sendBg<UsageSummaryResponse>({ type: 'RESET_USAGE_STATS' });
    if (res?.ok) {
      setUsageSummary(res);
      flashSaved();
    }
  };

  const handleCopyRedirect = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedRedirect(true);
      setTimeout(() => setCopiedRedirect(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const runSyncAction = async (
    type:
      | 'CHROME_SYNC_NOW'
      | 'CHROME_SYNC_PULL'
      | 'CHROME_SYNC_PUSH'
      | 'SYNC_CONNECT'
      | 'SYNC_DISCONNECT'
      | 'SYNC_NOW'
      | 'SYNC_PULL'
      | 'SYNC_PUSH',
    successText: (action?: SyncActionResponse['action']) => string,
  ) => {
    setSyncBusy(true);
    setSyncNotice(null);
    try {
      const msg: RuntimeMessage =
        type === 'SYNC_CONNECT'
          ? { type, googleClientId: sync?.googleClientId }
          : { type };
      const res = await sendBg<SyncActionResponse>(msg);
      if (res.state) {
        setExtState(res.state);
        setAutoDomainsDraft(formatDomainList(res.state.config.web.autoTranslateDomains));
        setExcludedDomainsDraft(formatDomainList(res.state.config.web.excludedDomains));
      }
      if (res.ok) {
        setSyncNotice({ kind: 'ok', text: successText(res.action) });
      } else {
        setSyncNotice({ kind: 'err', text: res.error || '同步操作失败' });
      }
    } catch (err) {
      setSyncNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSyncBusy(false);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qingyi-config-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSyncNotice({ kind: 'info', text: '已导出本地配置文件 JSON（注意妥善保管其中的 API Key）' });
  };

  const handleImportJson = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as DeepPartial<SyncableConfig>;
      const merged = mergeConfig(parsed);
      const next = await updateConfig(merged);
      setAutoDomainsDraft(formatDomainList(next.config.web.autoTranslateDomains));
      setExcludedDomainsDraft(formatDomainList(next.config.web.excludedDomains));
      setSyncNotice({ kind: 'ok', text: '配置已成功导入并保存' });
    } catch {
      setSyncNotice({ kind: 'err', text: '导入失败：文件不是有效的 JSON 配置文件' });
    }
  };

  const handleClearCache = async () => {
    const res = await sendBg<CacheStatsResponse>({ type: 'CLEAR_CACHE' });
    if (res?.ok) {
      setCacheStats({ translations: 0, contexts: 0 });
      flashSaved();
    }
  };

  const previewTokens = useMemo(() => {
    if (!config.web.highlightKeyPoints) return null;
    return parseEmphasisMarkup(PREVIEW_TRANS);
  }, [config.web.highlightKeyPoints]);

  if (!extState) {
    return (
      <div className="options-page">
        <p className="subtitle">正在加载设置…</p>
      </div>
    );
  }

  return (
    <div className="options-page">
      <header className="page-header">
        <div>
          <h1>轻译 设置</h1>
          <p className="subtitle">双语网页阅读 · YouTube 双语字幕 · Google 网盘配置同步</p>
        </div>
        <span className={`save-badge ${savedVisible ? 'visible' : ''}`}>✓ 已自动保存</span>
      </header>

      {/* Section 1: Translation Engine & Quality */}
      <section className="section-card" id="engine">
        <div className="section-head">
          <h2>1. 翻译引擎与译文质量</h2>
          <p>默认使用零配置的免费 Google 翻译；如需更细腻、本土化、带重点高亮的译文，可接入 DeepSeek API。</p>
        </div>

        <div className="field-grid">
          <div className="field">
            <label className="field-label" htmlFor="target-lang">目标语言</label>
            <select
              id="target-lang"
              value={config.targetLang}
              onChange={(e) => void updateConfig({ targetLang: e.target.value })}
            >
              {TARGET_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <span className="field-label">默认翻译风格（AI 模式生效）</span>
            <div className="pill-row">
              {([
                ['natural', '地道自然'],
                ['faithful', '精准直译'],
                ['academic', '专业严谨'],
              ] as Array<[TranslationStyle, string]>).map(([style, label]) => (
                <button
                  key={style}
                  type="button"
                  className={`pill-btn ${config.style === style ? 'active' : ''}`}
                  onClick={() => void updateConfig({ style })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">网页文章引擎</span>
            <div className="pill-row">
              {([
                ['google-free', 'Google 免费翻译'],
                ['openai-compat', 'DeepSeek / AI 接口'],
              ] as Array<[ProviderId, string]>).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`pill-btn ${config.webProvider === id ? 'active' : ''}`}
                  onClick={() => void updateConfig({ webProvider: id })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">YouTube 字幕引擎</span>
            <div className="pill-row">
              {([
                ['google-free', 'Google 免费翻译'],
                ['openai-compat', 'DeepSeek / AI 接口'],
              ] as Array<[ProviderId, string]>).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`pill-btn ${config.youtubeProvider === id ? 'active' : ''}`}
                  onClick={() => void updateConfig({ youtubeProvider: id })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="sub-panel">
          <div className="field">
            <span className="field-label">AI 接口配置（可选，兼容所有 OpenAI 格式接口）</span>
            <div className="pill-row">
              {(['deepseek', 'openai', 'custom'] as AIPreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`pill-btn ${config.ai.preset === preset ? 'active' : ''}`}
                  onClick={() => handlePresetChange(preset)}
                >
                  {AI_PRESETS[preset].label}
                </button>
              ))}
            </div>
          </div>

          <div className="field-grid">
            <div className="field">
              <label className="field-label" htmlFor="ai-base-url">Base URL</label>
              <input
                id="ai-base-url"
                type="url"
                className="mono"
                value={config.ai.baseUrl}
                placeholder="https://api.deepseek.com"
                onChange={(e) => void updateConfig({ ai: { baseUrl: e.target.value } })}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="ai-model">模型名称</label>
              <input
                id="ai-model"
                type="text"
                className="mono"
                value={config.ai.model}
                placeholder="deepseek-flash"
                onChange={(e) => void updateConfig({ ai: { model: e.target.value } })}
              />
              {AI_PRESETS[config.ai.preset].quickModels.length > 0 && (
                <div className="pill-row">
                  {AI_PRESETS[config.ai.preset].quickModels.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`pill-btn mono ${config.ai.model === m ? 'active' : ''}`}
                      onClick={() => void updateConfig({ ai: { model: m } })}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="ai-api-key">API Key</label>
            <div className="input-with-btn">
              <input
                id="ai-api-key"
                type={showApiKey ? 'text' : 'password'}
                className="mono"
                value={config.ai.apiKey}
                placeholder="sk-..."
                onChange={(e) => void updateConfig({ ai: { apiKey: e.target.value } })}
              />
              <button
                type="button"
                className="btn"
                onClick={() => setShowApiKey((v) => !v)}
              >
                {showApiKey ? '隐藏' : '显示'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={testingAI}
                onClick={() => void handleTestAI()}
              >
                {testingAI ? '测试中…' : '测试连接'}
              </button>
            </div>
          </div>

          {testResult && (
            <div className={`status-banner ${testResult.ok ? 'ok' : 'err'}`}>
              {testResult.ok
                ? `连接成功（${testResult.latencyMs}ms，模型：${testResult.model}）— 示例译文：${testResult.sample}`
                : `连接失败：${testResult.error}`}
            </div>
          )}

          {(isDeepSeekConfig(config.ai) || (usageSummary?.total.requests ?? 0) > 0) && (() => {
            const isDS = isDeepSeekConfig(config.ai);
            const hasKey = Boolean(config.ai.apiKey.trim());
            const balance = usageSummary?.balance;
            const currency: 'CNY' | 'USD' = balance?.currency === 'USD' ? 'USD' : 'CNY';
            const today = usageSummary?.today;
            const total = usageSummary?.total;
            const todayPrompt = (today?.promptCacheHitTokens ?? 0) + (today?.promptCacheMissTokens ?? 0);
            const todayHitRate = getCacheHitRate(today?.promptCacheHitTokens ?? 0, todayPrompt);
            const todayCost = currency === 'USD' ? (today?.costUsd ?? 0) : (today?.costCny ?? 0);
            const totalCost = currency === 'USD' ? (total?.costUsd ?? 0) : (total?.costCny ?? 0);

            return (
              <div className="usage-panel">
                <div className="usage-grid">
                  <div className="usage-stat">
                    <span className="usage-stat-label">DeepSeek 账户余额</span>
                    <span className="usage-stat-val">
                      {!isDS
                        ? '非 DeepSeek'
                        : !hasKey
                          ? '待填 Key'
                          : balance
                            ? formatBalance(balance.totalBalance, balance.currency)
                            : '--'}
                    </span>
                    <span className="usage-stat-sub">
                      {!isDS
                        ? '仅 DeepSeek 官方接口支持余额查询'
                        : !hasKey
                          ? '填写 API Key 后可实时查询'
                          : balance
                            ? `充值 ${formatBalance(balance.toppedUpBalance, balance.currency)} · 赠金 ${formatBalance(balance.grantedBalance, balance.currency)}`
                            : usageSummary?.balanceError ?? '点击下方刷新余额'}
                    </span>
                  </div>

                  <div className="usage-stat">
                    <span className="usage-stat-label">今日消耗（估算）</span>
                    <span className="usage-stat-val">
                      {isDS
                        ? formatCost(todayCost, currency)
                        : `${formatTokenCount(today?.totalTokens ?? 0)} tokens`}
                    </span>
                    <span className="usage-stat-sub">
                      {today?.requests ?? 0} 次 · {formatTokenCount(today?.totalTokens ?? 0)} tokens
                      {todayPrompt > 0 ? ` · 缓存 ${todayHitRate}%` : ''}
                    </span>
                  </div>

                  <div className="usage-stat">
                    <span className="usage-stat-label">累计消耗（估算）</span>
                    <span className="usage-stat-val">
                      {isDS
                        ? formatCost(totalCost, currency)
                        : `${formatTokenCount(total?.totalTokens ?? 0)} tokens`}
                    </span>
                    <span className="usage-stat-sub">
                      {total?.requests ?? 0} 次 · {formatTokenCount(total?.totalTokens ?? 0)} tokens
                    </span>
                  </div>
                </div>

                <div className="usage-footer">
                  <div className="btn-row">
                    {isDS && (
                      <button
                        type="button"
                        className="btn"
                        disabled={balanceBusy || !hasKey}
                        onClick={() => void refreshBalance(true, config.ai)}
                      >
                        {balanceBusy ? '查询中…' : '刷新余额'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void handleResetUsage()}
                    >
                      清零本地统计
                    </button>
                  </div>
                  <span className="usage-note">
                    已按官方 Context Cache 命中与北京时间峰谷定价估算（当前：
                    {usageSummary?.isPeakNow ? '高峰标准时段' : '错峰半价时段'}）
                  </span>
                </div>
              </div>
            );
          })()}

          <div className="switch-row">
            <div className="switch-meta">
              <span className="switch-title">上下文智能预读（Smart Context）</span>
              <span className="switch-desc">网页与 YouTube 视频均自动结合「全篇主题术语表 + 前后段落/台词上下文」翻译，消除指代歧义并保持全篇术语一致（AI 模式生效）。</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={config.smartContext}
                onChange={(e) => void updateConfig({ smartContext: e.target.checked })}
              />
              <span className="slider" />
            </label>
          </div>

          <details className="guide">
            <summary>自定义补充翻译偏好（可选）</summary>
            <div className="field" style={{ marginTop: 10 }}>
              <textarea
                placeholder="例如：遇到 AI 领域术语如 Agent、Token 请保留英文或采用社区常用译法；语气更轻松口语一些。"
                value={config.ai.customPromptNote}
                onChange={(e) => void updateConfig({ ai: { customPromptNote: e.target.value } })}
              />
            </div>
          </details>
        </div>
      </section>

      {/* Section 2: Web Reading & Emphasis */}
      <section className="section-card" id="web">
        <div className="section-head">
          <h2>2. 网页阅读与重点强调</h2>
          <p>支持中文首行缩进两字、柔和背景重点标记与粗体关键词，让长文扫读更轻松。</p>
        </div>

        <div className="preview-box">
          <div className="preview-label">实时排版预览（{config.web.displayMode === 'translation-only' ? '仅译文' : '双语对照'}）</div>
          {config.web.displayMode !== 'translation-only' && (
            <p className="preview-orig">{PREVIEW_ORIG}</p>
          )}
          <span
            className={`preview-trans theme-${config.web.theme} hl-${config.web.highlightColor} ${config.web.firstLineIndent ? 'indent' : ''}`}
          >
            {previewTokens
              ? previewTokens.map((tok, i) => {
                  if (tok.type === 'mark') {
                    return (
                      <mark key={i} className="mark">
                        {tok.text}
                      </mark>
                    );
                  }
                  if (tok.type === 'bold') {
                    return (
                      <strong key={i} className="bold">
                        {tok.text}
                      </strong>
                    );
                  }
                  return <span key={i}>{tok.text}</span>;
                })
              : stripEmphasisMarkup(PREVIEW_TRANS)}
          </span>
        </div>

        <div className="field-grid">
          <div className="field">
            <span className="field-label">译文样式</span>
            <div className="pill-row">
              {([
                ['highlight-card', '柔和底色'],
                ['left-border', '左侧竖线'],
                ['clean', '极简纯净'],
              ] as Array<[WebTheme, string]>).map(([theme, label]) => (
                <button
                  key={theme}
                  type="button"
                  className={`pill-btn ${config.web.theme === theme ? 'active' : ''}`}
                  onClick={() => void updateConfig({ web: { theme } })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">强调配色</span>
            <div className="pill-row">
              {([
                ['amber', '暖黄'],
                ['teal', '柔青'],
                ['lavender', '柔紫'],
              ] as Array<[HighlightColor, string]>).map(([color, label]) => (
                <button
                  key={color}
                  type="button"
                  className={`pill-btn ${config.web.highlightColor === color ? 'active' : ''}`}
                  onClick={() => void updateConfig({ web: { highlightColor: color } })}
                >
                  <span className={`swatch ${color}`} />
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="switch-row">
          <div className="switch-meta">
            <span className="switch-title">首行缩进两字（中文阅读习惯）</span>
            <span className="switch-desc">正文段落开头自动空 2 个汉字宽度，标题与列表项保持左对齐。</span>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={config.web.firstLineIndent}
              onChange={(e) => void updateConfig({ web: { firstLineIndent: e.target.checked } })}
            />
            <span className="slider" />
          </label>
        </div>

        <div className="switch-row">
          <div className="switch-meta">
            <span className="switch-title">重点智能高亮与粗体</span>
            <span className="switch-desc">AI 模式下在长段落克制标出 1～2 处核心结论背景色与关键术语粗体。</span>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={config.web.highlightKeyPoints}
              onChange={(e) => void updateConfig({ web: { highlightKeyPoints: e.target.checked } })}
            />
            <span className="slider" />
          </label>
        </div>

        <div className="switch-row">
          <div className="switch-meta">
            <span className="switch-title">悬停段落按 Alt 单段翻译</span>
            <span className="switch-desc">鼠标移到任意段落上轻按一下 Alt 键，即可单独展开或收起该段译文。</span>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={config.web.hoverTranslate}
              onChange={(e) => void updateConfig({ web: { hoverTranslate: e.target.checked } })}
            />
            <span className="slider" />
          </label>
        </div>

        <div className="switch-row">
          <div className="switch-meta">
            <span className="switch-title">右侧边缘显示快捷开关按钮</span>
            <span className="switch-desc">方便鼠标一键切换网页翻译状态，YouTube 视频页会自动隐藏。</span>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={config.web.showFloatingButton}
              onChange={(e) => void updateConfig({ web: { showFloatingButton: e.target.checked } })}
            />
            <span className="slider" />
          </label>
        </div>

        <div className="field-grid">
          <div className="field">
            <label className="field-label" htmlFor="auto-domains">自动翻译域名（每行一个）</label>
            <textarea
              id="auto-domains"
              className="mono"
              placeholder={'paulgraham.com\nmedium.com'}
              value={autoDomainsDraft}
              onChange={(e) => setAutoDomainsDraft(e.target.value)}
              onBlur={() =>
                void updateConfig({
                  web: { autoTranslateDomains: parseDomainList(autoDomainsDraft) },
                })
              }
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="excluded-domains">排除域名（每行一个）</label>
            <textarea
              id="excluded-domains"
              className="mono"
              placeholder={'localhost\ninternal.company.com'}
              value={excludedDomainsDraft}
              onChange={(e) => setExcludedDomainsDraft(e.target.value)}
              onBlur={() =>
                void updateConfig({
                  web: { excludedDomains: parseDomainList(excludedDomainsDraft) },
                })
              }
            />
          </div>
        </div>
      </section>

      {/* Section 3: YouTube Bilingual Subtitles */}
      <section className="section-card" id="youtube">
        <div className="section-head">
          <h2>3. YouTube 双语字幕</h2>
          <p>被动捕获播放器字幕轨并自动合并碎片句，避免 YouTube 字幕校验失效，播放更顺滑。</p>
        </div>

        <div className="switch-row">
          <div className="switch-meta">
            <span className="switch-title">打开 YouTube 视频时默认启用</span>
            <span className="switch-desc">播放器右下角也提供独立「双 / 译」开关按钮，可随时切换。</span>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={config.youtube.enabledByDefault}
              onChange={(e) => void updateConfig({ youtube: { enabledByDefault: e.target.checked } })}
            />
            <span className="slider" />
          </label>
        </div>

        <div className="field-grid">
          <div className="field">
            <span className="field-label">默认显示模式</span>
            <div className="pill-row">
              {([
                ['bilingual', '双语'],
                ['translation-only', '仅译文'],
                ['original-only', '仅原文'],
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`pill-btn ${config.youtube.displayMode === mode ? 'active' : ''}`}
                  onClick={() => void updateConfig({ youtube: { displayMode: mode } })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">双语排列顺序</span>
            <div className="pill-row">
              {([
                ['translation-top', '译文在上'],
                ['original-top', '原文在上'],
              ] as const).map(([order, label]) => (
                <button
                  key={order}
                  type="button"
                  className={`pill-btn ${config.youtube.order === order ? 'active' : ''}`}
                  onClick={() => void updateConfig({ youtube: { order } })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">字幕字号</span>
            <div className="range-row">
              <input
                type="range"
                min={14}
                max={34}
                step={1}
                value={config.youtube.fontSize}
                onChange={(e) =>
                  void updateConfig({ youtube: { fontSize: Number(e.target.value) } })
                }
              />
              <span className="range-val">{config.youtube.fontSize}px</span>
            </div>
          </div>

          <div className="field">
            <span className="field-label">背景不透明度</span>
            <div className="range-row">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(config.youtube.bgOpacity * 100)}
                onChange={(e) =>
                  void updateConfig({ youtube: { bgOpacity: Number(e.target.value) / 100 } })
                }
              />
              <span className="range-val">{Math.round(config.youtube.bgOpacity * 100)}%</span>
            </div>
          </div>
        </div>

        <div className="switch-row">
          <div className="switch-meta">
            <span className="switch-title">鼠标悬停字幕时自动暂停视频</span>
            <span className="switch-desc">移开鼠标后自动继续播放，适合精看某一句表达。</span>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={config.youtube.hoverPause}
              onChange={(e) => void updateConfig({ youtube: { hoverPause: e.target.checked } })}
            />
            <span className="slider" />
          </label>
        </div>
      </section>

      {/* Section 4: Cross-Device Sync */}
      <section className="section-card" id="sync">
        <div className="section-head">
          <h2>4. 跨电脑配置同步</h2>
          <p>默认通过 Chrome 登录的 Google 账号自动同步全部设置（零配置）；也支持本地 JSON 备份或高级 Google 网盘文件同步。</p>
        </div>

        <div className="sync-meta-bar">
          <span>
            <strong>Chrome 账号自动同步：</strong>
            {(sync?.chromeSyncEnabled ?? true) ? '已开启 · 零配置' : '已关闭'}
          </span>
          <span>
            上次同步：{formatTime(sync?.chromeSyncLastAt ?? null)} · 占用 {((sync?.chromeSyncBytes ?? 0) / 1024).toFixed(1)} KB / 100 KB
          </span>
        </div>

        <div className="switch-row">
          <div className="switch-meta">
            <span className="switch-title">开启 Chrome 账号自动同步（推荐）</span>
            <span className="switch-desc">
              两台电脑登录同一个 Google 账号并开启 Chrome 同步后，API Key、翻译风格、首行缩进与字幕设置自动同步（无需注册或填 Client ID）。
            </span>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={sync?.chromeSyncEnabled ?? true}
              onChange={(e) => void updateSyncPrefs({ chromeSyncEnabled: e.target.checked })}
            />
            <span className="slider" />
          </label>
        </div>

        <div className="btn-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={syncBusy}
            onClick={() =>
              void runSyncAction('CHROME_SYNC_NOW', (action) =>
                action === 'pull'
                  ? '已从 Chrome 账号云端拉取较新配置'
                  : action === 'push'
                    ? '已将当前配置推送至 Chrome 账号云端'
                    : '本地与 Chrome 账号云端已一致',
              )
            }
          >
            {syncBusy ? '同步中…' : '立即同步'}
          </button>
          <button
            type="button"
            className="btn"
            disabled={syncBusy}
            onClick={() => void runSyncAction('CHROME_SYNC_PULL', () => '已从 Chrome 账号云端覆盖本地设置')}
          >
            从云端拉取
          </button>
          <button
            type="button"
            className="btn"
            disabled={syncBusy}
            onClick={() => void runSyncAction('CHROME_SYNC_PUSH', () => '已将当前设置推送到 Chrome 账号云端')}
          >
            推送到云端
          </button>
        </div>

        {syncNotice && <div className={`status-banner ${syncNotice.kind}`}>{syncNotice.text}</div>}
        {!syncNotice && sync?.chromeSyncError && (
          <div className="status-banner err">Chrome 同步提示：{sync.chromeSyncError}</div>
        )}

        <div className="btn-row">
          <button type="button" className="btn" onClick={handleExportJson}>
            导出配置 JSON
          </button>
          <button type="button" className="btn" onClick={() => fileInputRef.current?.click()}>
            导入配置 JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportJson(e)}
          />
        </div>

        <details className="guide" open={Boolean(sync?.connected)}>
          <summary>高级选项：Google 网盘文件同步（可选，需自建 OAuth Client ID）</summary>
          <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p className="field-hint">
              仅申请最小权限（drive.file），只在你的 Google 网盘里读写一个 qingyi-config.json 文件，无法访问其他任何网盘文件。
            </p>

            {sync?.connected && (
              <div className="sync-meta-bar">
                <span>
                  <strong>已连接网盘：</strong>{sync.userEmail || 'Google 账号'}
                </span>
                <span>上次同步：{formatTime(sync.lastSyncedAt)}</span>
              </div>
            )}

            <div className="field">
              <span className="field-label">固定回调地址（Redirect URI）</span>
              <div className="input-with-btn">
                <input type="text" className="mono" readOnly value={redirectUri} />
                <button type="button" className="btn" onClick={() => void handleCopyRedirect()}>
                  {copiedRedirect ? '已复制' : '复制'}
                </button>
              </div>
              <span className="field-hint">
                本扩展已锁定固定公钥，无论在哪台电脑加载 dist/，插件 ID 与此回调地址都完全相同。
              </span>
            </div>

            <ol style={{ marginTop: 0 }}>
              <li>打开 Google Cloud Console，新建一个免费项目（无需绑定信用卡）。</li>
              <li>进入「API 和服务 → 库」，搜索并启用 <strong>Google Drive API</strong>。</li>
              <li>进入「Google Auth Platform / OAuth 同意屏幕」，选择 External，填写应用名并在「测试用户」中添加你自己的 Gmail。</li>
              <li>进入「凭据 → 创建凭据 → OAuth 客户端 ID」，应用类型选择 <strong>Web 应用（Web application）</strong>，在「已获授权的重定向 URI」中粘贴上方的回调地址。</li>
              <li>复制生成的 Client ID 粘贴到下方输入框，点击「连接 Google 网盘」即可。</li>
            </ol>

            <div className="field">
              <label className="field-label" htmlFor="google-client-id">Google OAuth Client ID</label>
              <input
                id="google-client-id"
                type="text"
                className="mono"
                placeholder="xxxxx.apps.googleusercontent.com"
                value={sync?.googleClientId || ''}
                onChange={(e) => void updateSyncPrefs({ googleClientId: e.target.value })}
              />
            </div>

            <div className="btn-row">
              {!sync?.connected ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={syncBusy}
                  onClick={() =>
                    void runSyncAction('SYNC_CONNECT', (action) =>
                      action === 'pull'
                        ? '已连接并从 Google 网盘拉取了最新配置！'
                        : action === 'push'
                          ? '已连接并将当前配置上传到 Google 网盘！'
                          : '已连接到 Google 网盘！',
                    )
                  }
                >
                  {syncBusy ? '正在连接…' : '连接 Google 网盘'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={syncBusy}
                    onClick={() =>
                      void runSyncAction('SYNC_NOW', (action) =>
                        action === 'pull'
                          ? '已从 Google 网盘拉取较新配置'
                          : action === 'push'
                            ? '已将本地较新配置推送至 Google 网盘'
                            : '本地与 Google 网盘已完全一致',
                      )
                    }
                  >
                    {syncBusy ? '同步中…' : '立即同步网盘'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={syncBusy}
                    onClick={() => void runSyncAction('SYNC_PULL', () => '已用网盘配置覆盖本地设置')}
                  >
                    从网盘覆盖本地
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={syncBusy}
                    onClick={() => void runSyncAction('SYNC_PUSH', () => '已用本地配置覆盖网盘文件')}
                  >
                    推送到网盘
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={syncBusy}
                    onClick={() => void runSyncAction('SYNC_DISCONNECT', () => '已断开 Google 网盘连接')}
                  >
                    断开连接
                  </button>
                </>
              )}
            </div>

            {!syncNotice && sync?.lastError && (
              <div className="status-banner err">网盘同步提示：{sync.lastError}</div>
            )}

            <div className="sub-panel">
              <div className="switch-row">
                <div className="switch-meta">
                  <span className="switch-title">自动网盘同步</span>
                  <span className="switch-desc">修改设置后自动防抖上传；浏览器启动及每 30 分钟静默检查网盘更新。</span>
                </div>
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={sync?.autoSync ?? true}
                    onChange={(e) => void updateSyncPrefs({ autoSync: e.target.checked })}
                  />
                  <span className="slider" />
                </label>
              </div>

              <div className="switch-row">
                <div className="switch-meta">
                  <span className="switch-title">使用同步密码加密上传（可选 AES-256-GCM）</span>
                  <span className="switch-desc">适合在配置中包含 API Key 且希望网盘文件本身为密文的场景。</span>
                </div>
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={sync?.encryptSync ?? false}
                    onChange={(e) => void updateSyncPrefs({ encryptSync: e.target.checked })}
                  />
                  <span className="slider" />
                </label>
              </div>

              {sync?.encryptSync && (
                <div className="field">
                  <label className="field-label" htmlFor="sync-pass">加密密码（仅保存在本地，不同步至云端）</label>
                  <input
                    id="sync-pass"
                    type="password"
                    placeholder="输入用于加解密云端配置的密码"
                    value={sync?.syncPassphrase || ''}
                    onChange={(e) => void updateSyncPrefs({ syncPassphrase: e.target.value })}
                  />
                </div>
              )}
            </div>
          </div>
        </details>
      </section>

      {/* Section 5: Local Cache */}
      <section className="section-card" id="cache">
        <div className="section-head">
          <h2>5. 本地译文缓存</h2>
          <p>已翻译的段落与上下文摘要会在本地缓存 14 天，再次打开文章或视频时秒开且不重复消耗额度。</p>
        </div>
        <div className="stats-row">
          <span className="field-hint">
            当前已缓存 <strong>{cacheStats.translations}</strong> 条译文，<strong>{cacheStats.contexts}</strong> 条上下文摘要。
          </span>
          <button type="button" className="btn" onClick={() => void handleClearCache()}>
            清空本地缓存
          </button>
        </div>
      </section>
    </div>
  );
}
