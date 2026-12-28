import { mergeConfig } from './defaults';
import { getConfig, getExtensionState, replaceConfig, saveSyncState } from './storage';
import type { DeepPartial, SyncActionResponse, SyncableConfig } from './types';

export const CHROME_SYNC_KEYS = [
  'qy_cfg_meta',
  'qy_cfg_core',
  'qy_cfg_ai',
  'qy_cfg_domains',
] as const;

export const CHROME_SYNC_QUOTA_BYTES = 102_400; // 100 KB total chrome.storage.sync quota

const KEY_META = 'qy_cfg_meta';
const KEY_CORE = 'qy_cfg_core';
const KEY_AI = 'qy_cfg_ai';
const KEY_DOMAINS = 'qy_cfg_domains';

/** Splits config into 4 compact chrome.storage.sync keys to stay well under 8 KB per item. */
export function packConfigForChromeSync(config: SyncableConfig): Record<string, unknown> {
  const { autoTranslateDomains, excludedDomains, ...webCore } = config.web;
  return {
    [KEY_META]: {
      schemaVersion: 1,
      updatedAt: config.updatedAt,
    },
    [KEY_CORE]: {
      targetLang: config.targetLang,
      webProvider: config.webProvider,
      youtubeProvider: config.youtubeProvider,
      style: config.style,
      smartContext: config.smartContext,
      web: webCore,
      youtube: config.youtube,
    },
    [KEY_AI]: {
      ...config.ai,
    },
    [KEY_DOMAINS]: {
      autoTranslateDomains: [...autoTranslateDomains],
      excludedDomains: [...excludedDomains],
    },
  };
}

/** Reassembles a SyncableConfig from chrome.storage.sync items, or null if none exists yet. */
export function unpackConfigFromChromeSync(items: Record<string, unknown>): SyncableConfig | null {
  const meta = items[KEY_META] as { schemaVersion?: number; updatedAt?: number } | undefined;
  const core = items[KEY_CORE] as DeepPartial<SyncableConfig> | undefined;
  if (!meta || typeof meta !== 'object' || !core || typeof core !== 'object') {
    return null;
  }

  const ai = items[KEY_AI] as DeepPartial<SyncableConfig['ai']> | undefined;
  const domains = items[KEY_DOMAINS] as
    | { autoTranslateDomains?: string[]; excludedDomains?: string[] }
    | undefined;

  const partial: DeepPartial<SyncableConfig> = {
    schemaVersion: 1,
    updatedAt: typeof meta.updatedAt === 'number' ? meta.updatedAt : 0,
    targetLang: core.targetLang,
    webProvider: core.webProvider,
    youtubeProvider: core.youtubeProvider,
    style: core.style,
    smartContext: core.smartContext,
    ai: ai && typeof ai === 'object' ? ai : undefined,
    web: {
      ...(core.web && typeof core.web === 'object' ? core.web : {}),
      autoTranslateDomains: Array.isArray(domains?.autoTranslateDomains)
        ? domains.autoTranslateDomains
        : undefined,
      excludedDomains: Array.isArray(domains?.excludedDomains)
        ? domains.excludedDomains
        : undefined,
    },
    youtube: core.youtube && typeof core.youtube === 'object' ? core.youtube : undefined,
  };

  return mergeConfig(partial);
}

/** Estimates UTF-8 byte usage matching Chrome's key + JSON stringified value calculation. */
export function estimateSyncBytes(items: Record<string, unknown>): number {
  const encoder = new TextEncoder();
  let total = 0;
  for (const [key, value] of Object.entries(items)) {
    total += encoder.encode(key).length;
    total += encoder.encode(JSON.stringify(value ?? null)).length;
  }
  return total;
}

export function reconcileChromeSync(
  localConfig: SyncableConfig,
  remoteConfig: SyncableConfig | null,
): 'pull' | 'push' | 'noop' {
  if (!remoteConfig) {
    return localConfig.updatedAt > 0 ? 'push' : 'noop';
  }
  if (remoteConfig.updatedAt > localConfig.updatedAt) {
    return 'pull';
  }
  if (localConfig.updatedAt > remoteConfig.updatedAt) {
    return 'push';
  }
  return 'noop';
}

async function getBytesInUse(packedFallback: Record<string, unknown>): Promise<number> {
  if (typeof chrome.storage.sync.getBytesInUse === 'function') {
    try {
      return await chrome.storage.sync.getBytesInUse([...CHROME_SYNC_KEYS]);
    } catch {
      // fall through to local estimate
    }
  }
  return estimateSyncBytes(packedFallback);
}

export async function readConfigFromChromeSync(): Promise<{
  config: SyncableConfig | null;
  bytes: number;
}> {
  const items = await chrome.storage.sync.get([...CHROME_SYNC_KEYS]);
  const config = unpackConfigFromChromeSync(items);
  const bytes = await getBytesInUse(items);
  return { config, bytes };
}

export async function writeConfigToChromeSync(config: SyncableConfig): Promise<number> {
  const packed = packConfigForChromeSync(config);
  const estimated = estimateSyncBytes(packed);
  if (estimated > CHROME_SYNC_QUOTA_BYTES) {
    throw new Error(`配置超出 Chrome 同步空间上限（${(estimated / 1024).toFixed(1)} KB / 100 KB），请精简域名列表`);
  }
  await chrome.storage.sync.set(packed);
  const bytes = await getBytesInUse(packed);
  await saveSyncState({
    chromeSyncLastAt: Date.now(),
    chromeSyncBytes: bytes,
    chromeSyncError: null,
  });
  return bytes;
}

export async function syncWithChromeAccount(): Promise<SyncActionResponse> {
  try {
    const [localConfig, remote] = await Promise.all([
      getConfig(),
      readConfigFromChromeSync(),
    ]);
    const action = reconcileChromeSync(localConfig, remote.config);

    if (action === 'pull' && remote.config) {
      await replaceConfig(remote.config);
      await saveSyncState({
        chromeSyncLastAt: Date.now(),
        chromeSyncBytes: remote.bytes,
        chromeSyncError: null,
      });
    } else if (action === 'push') {
      await writeConfigToChromeSync(localConfig);
    } else {
      await saveSyncState({
        chromeSyncLastAt: Date.now(),
        chromeSyncBytes: remote.bytes,
        chromeSyncError: null,
      });
    }

    return {
      ok: true,
      action,
      state: await getExtensionState(),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await saveSyncState({ chromeSyncError: msg });
    return {
      ok: false,
      state: await getExtensionState(),
      error: msg,
    };
  }
}

export async function pullFromChromeSync(): Promise<SyncActionResponse> {
  try {
    const remote = await readConfigFromChromeSync();
    if (!remote.config) {
      const msg = 'Chrome 账号云端尚无已保存的配置，请先在另一台已配置的电脑上推送一次';
      await saveSyncState({ chromeSyncError: msg });
      return {
        ok: false,
        state: await getExtensionState(),
        error: msg,
      };
    }

    await replaceConfig(remote.config);
    await saveSyncState({
      chromeSyncLastAt: Date.now(),
      chromeSyncBytes: remote.bytes,
      chromeSyncError: null,
    });
    return {
      ok: true,
      action: 'pull',
      state: await getExtensionState(),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await saveSyncState({ chromeSyncError: msg });
    return {
      ok: false,
      state: await getExtensionState(),
      error: msg,
    };
  }
}

export async function pushToChromeSync(): Promise<SyncActionResponse> {
  try {
    const localConfig = await getConfig();
    const stamped: SyncableConfig = { ...localConfig, updatedAt: Date.now() };
    await replaceConfig(stamped);
    await writeConfigToChromeSync(stamped);
    return {
      ok: true,
      action: 'push',
      state: await getExtensionState(),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await saveSyncState({ chromeSyncError: msg });
    return {
      ok: false,
      state: await getExtensionState(),
      error: msg,
    };
  }
}
