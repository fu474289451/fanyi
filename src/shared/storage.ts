import { DEFAULT_LOCAL_SYNC_STATE, mergeConfig } from './defaults';
import type { DeepPartial, ExtensionState, LocalSyncState, SyncableConfig } from './types';

const CONFIG_KEY = 'qingyi_config';
const SYNC_STATE_KEY = 'qingyi_sync_state';
const SYNC_CLIENT_ID_MIRROR_KEY = 'qingyi_google_client_id';

export async function getConfig(): Promise<SyncableConfig> {
  const result = await chrome.storage.local.get(CONFIG_KEY);
  return mergeConfig(result[CONFIG_KEY] as DeepPartial<SyncableConfig> | undefined);
}

export async function saveConfig(
  partial: DeepPartial<SyncableConfig>,
  options: { bumpUpdatedAt?: boolean } = {},
): Promise<SyncableConfig> {
  const current = await getConfig();
  const next = mergeConfig(partial, current);
  if (options.bumpUpdatedAt !== false) {
    next.updatedAt = Date.now();
  }
  await chrome.storage.local.set({ [CONFIG_KEY]: next });
  return next;
}

export async function replaceConfig(full: SyncableConfig): Promise<SyncableConfig> {
  const normalized = mergeConfig(full);
  await chrome.storage.local.set({ [CONFIG_KEY]: normalized });
  return normalized;
}

export async function getSyncState(): Promise<LocalSyncState> {
  const result = await chrome.storage.local.get(SYNC_STATE_KEY);
  const raw = result[SYNC_STATE_KEY] as Partial<LocalSyncState> | undefined;
  const merged: LocalSyncState = {
    ...DEFAULT_LOCAL_SYNC_STATE,
    ...(raw && typeof raw === 'object' ? raw : {}),
  };

  if (!merged.googleClientId) {
    try {
      const mirrored = await chrome.storage.sync.get(SYNC_CLIENT_ID_MIRROR_KEY);
      if (typeof mirrored[SYNC_CLIENT_ID_MIRROR_KEY] === 'string' && mirrored[SYNC_CLIENT_ID_MIRROR_KEY].trim()) {
        merged.googleClientId = mirrored[SYNC_CLIENT_ID_MIRROR_KEY].trim();
      }
    } catch {
      // chrome.storage.sync may be unavailable or disabled
    }
  }

  return merged;
}

export async function saveSyncState(partial: Partial<LocalSyncState>): Promise<LocalSyncState> {
  const current = await getSyncState();
  const next: LocalSyncState = {
    ...current,
    ...partial,
  };
  await chrome.storage.local.set({ [SYNC_STATE_KEY]: next });

  if (typeof partial.googleClientId === 'string') {
    try {
      await chrome.storage.sync.set({
        [SYNC_CLIENT_ID_MIRROR_KEY]: partial.googleClientId.trim(),
      });
    } catch {
      // Ignore sync mirror failures
    }
  }

  return next;
}

export function sanitizeSyncState(state: LocalSyncState): Omit<LocalSyncState, 'accessToken'> {
  const { accessToken: _token, ...rest } = state;
  return rest;
}

export async function getExtensionState(): Promise<ExtensionState> {
  const [config, sync] = await Promise.all([getConfig(), getSyncState()]);
  return {
    config,
    sync: sanitizeSyncState(sync),
  };
}
