import { generateContextSummary, translateSegments } from '../providers';
import { fetchDeepSeekBalance, testAIConnection } from '../providers/openai-compat';
import { clearAllCache, getCacheStats } from '../shared/cache';
import {
  CHROME_SYNC_KEYS,
  pullFromChromeSync,
  pushToChromeSync,
  readConfigFromChromeSync,
  syncWithChromeAccount,
  writeConfigToChromeSync,
} from '../shared/chrome-sync';
import {
  getConfig,
  getExtensionState,
  getSyncState,
  replaceConfig,
  saveConfig,
  saveSyncState,
} from '../shared/storage';
import type { RuntimeMessage } from '../shared/types';
import {
  getUsageSummary,
  isDeepSeekConfig,
  resetUsageStats,
  saveBalanceResult,
} from '../shared/usage';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  pullFromDrive,
  pushToDrive,
  syncWithDrive,
} from '../sync/google-drive';

const AUTO_SYNC_ALARM = 'qingyi-auto-sync';
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let chromePushTimer: ReturnType<typeof setTimeout> | null = null;
let initialChromeSyncStarted = false;

function scheduleChromeSyncPush(): void {
  if (chromePushTimer) {
    clearTimeout(chromePushTimer);
  }
  chromePushTimer = setTimeout(() => {
    chromePushTimer = null;
    void (async () => {
      const syncState = await getSyncState();
      if (!syncState.chromeSyncEnabled) return;
      try {
        const config = await getConfig();
        await writeConfigToChromeSync(config);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await saveSyncState({ chromeSyncError: msg });
      }
    })();
  }, 600);
}

function scheduleAutoPush(): void {
  scheduleChromeSyncPush();
  if (pushTimer) {
    clearTimeout(pushTimer);
  }
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void (async () => {
      const syncState = await getSyncState();
      if (syncState.connected && syncState.autoSync) {
        await pushToDrive(false);
      }
    })();
  }, 2500);
}

async function ensureAlarm(): Promise<void> {
  try {
    const existing = await chrome.alarms.get(AUTO_SYNC_ALARM);
    if (!existing) {
      chrome.alarms.create(AUTO_SYNC_ALARM, { periodInMinutes: 30 });
    }
  } catch {
    // ignore in unsupported contexts
  }
}

async function runInitialChromeSync(): Promise<void> {
  if (initialChromeSyncStarted) return;
  initialChromeSyncStarted = true;
  try {
    const syncState = await getSyncState();
    if (syncState.chromeSyncEnabled) {
      await syncWithChromeAccount();
    }
  } catch {
    // ignore silent startup errors
  }
}

async function runSilentSync(): Promise<void> {
  const syncState = await getSyncState();
  if (syncState.chromeSyncEnabled) {
    await syncWithChromeAccount();
  }
  if (syncState.connected && syncState.autoSync) {
    await syncWithDrive({ interactive: false });
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void ensureAlarm();
  void (async () => {
    const syncState = await getSyncState();
    if (syncState.chromeSyncEnabled) {
      await syncWithChromeAccount();
    }
  })();
});

chrome.runtime.onStartup.addListener(() => {
  void ensureAlarm();
  void runSilentSync();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUTO_SYNC_ALARM) {
    void runSilentSync();
  }
});

// Listen for remote changes arriving via Chrome Account Sync without echoing writes back
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'sync') return;
  const touched = CHROME_SYNC_KEYS.some((key) => key in changes);
  if (!touched) return;

  void (async () => {
    const syncState = await getSyncState();
    if (!syncState.chromeSyncEnabled) return;
    try {
      const [localConfig, remote] = await Promise.all([
        getConfig(),
        readConfigFromChromeSync(),
      ]);
      if (remote.config && remote.config.updatedAt > localConfig.updatedAt) {
        await replaceConfig(remote.config);
        await saveSyncState({
          chromeSyncLastAt: Date.now(),
          chromeSyncBytes: remote.bytes,
          chromeSyncError: null,
        });
      }
    } catch {
      // ignore transient sync read errors
    }
  })();
});

chrome.commands.onCommand.addListener((command) => {
  if (command === 'toggle-page-translate') {
    void (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id !== undefined) {
        chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_PAGE_TRANSLATE' }).catch(() => {
          // Tab might be a chrome:// page or without content script
        });
      }
    })();
  }
});

async function handleMessage(message: RuntimeMessage): Promise<unknown> {
  switch (message.type) {
    case 'GET_STATE': {
      return getExtensionState();
    }

    case 'UPDATE_CONFIG': {
      await saveConfig(message.partial, { bumpUpdatedAt: true });
      scheduleAutoPush();
      return getExtensionState();
    }

    case 'UPDATE_SYNC_PREFS': {
      await saveSyncState(message.partial);
      return getExtensionState();
    }

    case 'CHROME_SYNC_NOW': {
      return syncWithChromeAccount();
    }

    case 'CHROME_SYNC_PULL': {
      return pullFromChromeSync();
    }

    case 'CHROME_SYNC_PUSH': {
      return pushToChromeSync();
    }

    case 'TRANSLATE_BATCH': {
      const config = await getConfig();
      return translateSegments({
        texts: message.texts,
        config,
        scene: message.scene,
        targetLang: message.targetLang,
        providerOverride: message.provider,
        title: message.title,
        contextSummary: message.contextSummary,
        prevContext: message.prevContext,
        nextContext: message.nextContext,
        highlightKeyPoints: message.highlightKeyPoints,
        skipCache: message.skipCache,
      });
    }

    case 'SUMMARIZE_CONTEXT': {
      const config = await getConfig();
      return generateContextSummary({
        urlOrId: message.urlOrId,
        title: message.title,
        sampleText: message.sampleText,
        scene: message.scene,
        config,
        targetLang: message.targetLang,
      });
    }

    case 'TEST_AI_CONNECTION': {
      return testAIConnection(message.ai);
    }

    case 'SYNC_CONNECT': {
      return connectGoogleDrive(message.googleClientId);
    }

    case 'SYNC_DISCONNECT': {
      return disconnectGoogleDrive();
    }

    case 'SYNC_NOW': {
      return syncWithDrive({ interactive: true });
    }

    case 'SYNC_PULL': {
      return pullFromDrive(true);
    }

    case 'SYNC_PUSH': {
      return pushToDrive(true);
    }

    case 'GET_CACHE_STATS': {
      const stats = await getCacheStats();
      return { ok: true, ...stats };
    }

    case 'CLEAR_CACHE': {
      await clearAllCache();
      return { ok: true, translations: 0, contexts: 0 };
    }

    case 'GET_USAGE_SUMMARY': {
      return getUsageSummary();
    }

    case 'REFRESH_DEEPSEEK_BALANCE': {
      const ai = message.ai ?? (await getConfig()).ai;
      if (!isDeepSeekConfig(ai) || !ai.apiKey.trim()) {
        return getUsageSummary();
      }
      const current = await getUsageSummary();
      if (!message.force && current.balance && Date.now() - current.balance.fetchedAt < 60_000) {
        return current;
      }
      try {
        const info = await fetchDeepSeekBalance(ai);
        return saveBalanceResult(info, null);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        return saveBalanceResult(current.balance, errMsg);
      }
    }

    case 'RESET_USAGE_STATS': {
      return resetUsageStats();
    }

    default:
      return { ok: false, error: '未知消息类型' };
  }
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage, _sender, sendResponse) => {
  if (!message || typeof message !== 'object' || !('type' in message)) {
    return false;
  }
  handleMessage(message)
    .then((result) => sendResponse(result))
    .catch((err) =>
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  return true; // keep channel open for async response
});

// Trigger initial Chrome account sync once per service-worker wake
void runInitialChromeSync();
