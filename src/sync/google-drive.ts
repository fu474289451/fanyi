import { decryptJson, encryptJson, isEncryptedEnvelope } from '../shared/crypto';
import { mergeConfig } from '../shared/defaults';
import {
  getConfig,
  getExtensionState,
  getSyncState,
  replaceConfig,
  saveSyncState,
} from '../shared/storage';
import type { DeepPartial, SyncActionResponse, SyncableConfig } from '../shared/types';
import { fetchUserEmail, getValidAccessToken, revokeToken } from './google-auth';

export const DRIVE_CONFIG_FILENAME = 'qingyi-config.json';
const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

export interface DriveFileMeta {
  id: string;
  name: string;
  modifiedTime?: string;
}

export function reconcileSync(params: {
  localConfig: SyncableConfig;
  remoteConfig: SyncableConfig | null;
  lastSyncedAt: number | null;
}): 'push' | 'pull' | 'noop' {
  if (!params.remoteConfig) return 'push';
  if (params.lastSyncedAt === null) return 'pull';
  if (params.remoteConfig.updatedAt > params.localConfig.updatedAt) return 'pull';
  if (params.localConfig.updatedAt > params.remoteConfig.updatedAt) return 'push';
  return 'noop';
}

export async function findConfigFile(token: string): Promise<DriveFileMeta | null> {
  const query = `name='${DRIVE_CONFIG_FILENAME}' and trashed=false`;
  const url = `${DRIVE_FILES_API}?q=${encodeURIComponent(query)}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=5`;

  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (resp.status === 401) {
    throw new Error('AUTH_EXPIRED');
  }
  if (!resp.ok) {
    const msg = await resp.text();
    throw new Error(`查询 Google 网盘文件失败 (${resp.status})：${msg.slice(0, 140)}`);
  }

  const data = (await resp.json()) as { files?: DriveFileMeta[] };
  return data.files && data.files.length > 0 ? data.files[0] : null;
}

export async function downloadConfigFile(
  token: string,
  fileId: string,
  passphrase: string,
): Promise<SyncableConfig> {
  const url = `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (resp.status === 401) {
    throw new Error('AUTH_EXPIRED');
  }
  if (!resp.ok) {
    const msg = await resp.text();
    throw new Error(`读取 Google 网盘配置失败 (${resp.status})：${msg.slice(0, 140)}`);
  }

  const raw: unknown = await resp.json();
  if (isEncryptedEnvelope(raw)) {
    const plaintext = await decryptJson(raw, passphrase);
    const parsed = JSON.parse(plaintext) as DeepPartial<SyncableConfig>;
    return mergeConfig(parsed);
  }

  return mergeConfig(raw as DeepPartial<SyncableConfig>);
}

function buildMultipartBody(metadata: Record<string, unknown>, contentJson: string, boundary: string): string {
  return [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    contentJson,
    `--${boundary}--`,
  ].join('\r\n');
}

export async function uploadConfigFile(
  token: string,
  config: SyncableConfig,
  existingFileId: string | null,
  encryption: { enabled: boolean; passphrase: string },
): Promise<DriveFileMeta> {
  const rawJson = JSON.stringify(config, null, 2);
  const payload = encryption.enabled
    ? JSON.stringify(await encryptJson(rawJson, encryption.passphrase), null, 2)
    : rawJson;

  const boundary = 'qingyi_boundary_' + Math.random().toString(36).slice(2);
  const metadata: Record<string, unknown> = existingFileId
    ? { name: DRIVE_CONFIG_FILENAME }
    : { name: DRIVE_CONFIG_FILENAME, mimeType: 'application/json' };

  const body = buildMultipartBody(metadata, payload, boundary);
  const url = existingFileId
    ? `${DRIVE_UPLOAD_API}/${encodeURIComponent(existingFileId)}?uploadType=multipart&fields=id,name,modifiedTime`
    : `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,modifiedTime`;

  const resp = await fetch(url, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (resp.status === 401) {
    throw new Error('AUTH_EXPIRED');
  }
  if (!resp.ok) {
    const msg = await resp.text();
    throw new Error(`上传配置到 Google 网盘失败 (${resp.status})：${msg.slice(0, 140)}`);
  }

  return (await resp.json()) as DriveFileMeta;
}

async function ensureToken(interactive: boolean, clientIdOverride?: string): Promise<string> {
  try {
    return await getValidAccessToken({ interactive, clientIdOverride });
  } catch (err) {
    await saveSyncState({
      lastError: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

export async function connectGoogleDrive(clientIdOverride?: string): Promise<SyncActionResponse> {
  try {
    const token = await ensureToken(true, clientIdOverride);
    const email = await fetchUserEmail(token);
    await saveSyncState({
      connected: true,
      userEmail: email,
      lastError: null,
    });

    // Immediately run a reconciliation sync on first connect
    const syncResult = await syncWithDrive({ interactive: false });
    if (!syncResult.ok) {
      return {
        ok: true,
        action: 'connected',
        state: await getExtensionState(),
        error: syncResult.error,
      };
    }
    return {
      ok: true,
      action: syncResult.action ?? 'connected',
      state: syncResult.state ?? (await getExtensionState()),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await saveSyncState({ lastError: msg });
    return {
      ok: false,
      state: await getExtensionState(),
      error: msg,
    };
  }
}

export async function disconnectGoogleDrive(): Promise<SyncActionResponse> {
  const syncState = await getSyncState();
  await revokeToken(syncState.accessToken);
  await saveSyncState({
    connected: false,
    userEmail: '',
    driveFileId: '',
    accessToken: null,
    tokenExpiresAt: 0,
    lastError: null,
  });
  return {
    ok: true,
    action: 'disconnected',
    state: await getExtensionState(),
  };
}

export async function syncWithDrive(options: { interactive?: boolean } = {}): Promise<SyncActionResponse> {
  const interactive = options.interactive ?? false;
  try {
    const token = await ensureToken(interactive);
    const [localConfig, syncState] = await Promise.all([getConfig(), getSyncState()]);
    const fileMeta = await findConfigFile(token);

    let remoteConfig: SyncableConfig | null = null;
    if (fileMeta) {
      remoteConfig = await downloadConfigFile(token, fileMeta.id, syncState.syncPassphrase);
    }

    const action = reconcileSync({
      localConfig,
      remoteConfig,
      lastSyncedAt: syncState.lastSyncedAt,
    });

    if (action === 'pull' && remoteConfig) {
      await replaceConfig(remoteConfig);
      await saveSyncState({
        driveFileId: fileMeta?.id ?? syncState.driveFileId,
        lastRemoteModifiedTime: fileMeta?.modifiedTime ?? null,
        lastSyncedAt: Date.now(),
        lastError: null,
      });
    } else if (action === 'push') {
      const configToUpload = localConfig.updatedAt > 0 ? localConfig : { ...localConfig, updatedAt: Date.now() };
      if (localConfig.updatedAt === 0) {
        await replaceConfig(configToUpload);
      }
      const uploaded = await uploadConfigFile(token, configToUpload, fileMeta?.id ?? null, {
        enabled: syncState.encryptSync,
        passphrase: syncState.syncPassphrase,
      });
      await saveSyncState({
        driveFileId: uploaded.id,
        lastRemoteModifiedTime: uploaded.modifiedTime ?? null,
        lastSyncedAt: Date.now(),
        lastError: null,
      });
    } else {
      await saveSyncState({
        driveFileId: fileMeta?.id ?? syncState.driveFileId,
        lastRemoteModifiedTime: fileMeta?.modifiedTime ?? syncState.lastRemoteModifiedTime,
        lastSyncedAt: Date.now(),
        lastError: null,
      });
    }

    return {
      ok: true,
      action,
      state: await getExtensionState(),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === 'AUTH_EXPIRED') {
      await saveSyncState({ accessToken: null, tokenExpiresAt: 0 });
      if (interactive) {
        return syncWithDrive({ interactive: false });
      }
      const friendly = 'Google 登录已过期，请点击「立即同步」重新授权';
      await saveSyncState({ lastError: friendly });
      return { ok: false, state: await getExtensionState(), error: friendly };
    }
    await saveSyncState({ lastError: msg });
    return { ok: false, state: await getExtensionState(), error: msg };
  }
}

export async function pullFromDrive(interactive = true): Promise<SyncActionResponse> {
  try {
    const token = await ensureToken(interactive);
    const syncState = await getSyncState();
    const fileMeta = await findConfigFile(token);
    if (!fileMeta) {
      const msg = `Google 网盘中尚未找到 ${DRIVE_CONFIG_FILENAME}`;
      await saveSyncState({ lastError: msg });
      return { ok: false, state: await getExtensionState(), error: msg };
    }
    const remoteConfig = await downloadConfigFile(token, fileMeta.id, syncState.syncPassphrase);
    await replaceConfig(remoteConfig);
    await saveSyncState({
      driveFileId: fileMeta.id,
      lastRemoteModifiedTime: fileMeta.modifiedTime ?? null,
      lastSyncedAt: Date.now(),
      lastError: null,
    });
    return { ok: true, action: 'pull', state: await getExtensionState() };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await saveSyncState({ lastError: msg });
    return { ok: false, state: await getExtensionState(), error: msg };
  }
}

export async function pushToDrive(interactive = true): Promise<SyncActionResponse> {
  try {
    const token = await ensureToken(interactive);
    const [localConfig, syncState] = await Promise.all([getConfig(), getSyncState()]);
    const fileMeta = await findConfigFile(token);
    const stamped = { ...localConfig, updatedAt: Date.now() };
    await replaceConfig(stamped);
    const uploaded = await uploadConfigFile(token, stamped, fileMeta?.id ?? null, {
      enabled: syncState.encryptSync,
      passphrase: syncState.syncPassphrase,
    });
    await saveSyncState({
      driveFileId: uploaded.id,
      lastRemoteModifiedTime: uploaded.modifiedTime ?? null,
      lastSyncedAt: Date.now(),
      lastError: null,
    });
    return { ok: true, action: 'push', state: await getExtensionState() };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await saveSyncState({ lastError: msg });
    return { ok: false, state: await getExtensionState(), error: msg };
  }
}
