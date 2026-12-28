import { generateContextSummary, translateSegments } from '../providers';
import { testAIConnection } from '../providers/openai-compat';
import { clearAllCache, getCacheStats } from '../shared/cache';
import { getConfig, getExtensionState, getSyncState, saveConfig, saveSyncState } from '../shared/storage';
import type { RuntimeMessage } from '../shared/types';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  pullFromDrive,
  pushToDrive,
  syncWithDrive,
} from '../sync/google-drive';

const AUTO_SYNC_ALARM = 'qingyi-auto-sync';
let pushTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleAutoPush(): void {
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

async function runSilentSync(): Promise<void> {
  const syncState = await getSyncState();
  if (syncState.connected && syncState.autoSync) {
    await syncWithDrive({ interactive: false });
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void ensureAlarm();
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

    case 'TRANSLATE_BATCH': {
      const config = await getConfig();
      return translateSegments({
        texts: message.texts,
        config,
        scene: message.scene,
        targetLang: message.targetLang,
        providerOverride: message.provider,
        contextSummary: message.contextSummary,
        recentDialogue: message.recentDialogue,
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
