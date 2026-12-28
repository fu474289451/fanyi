import { afterEach, describe, expect, it, vi } from 'vitest';
import { encryptJson } from '../shared/crypto';
import { DEFAULT_CONFIG, mergeConfig } from '../shared/defaults';
import {
  downloadConfigFile,
  findConfigFile,
  reconcileSync,
  uploadConfigFile,
} from '../sync/google-drive';

describe('Google Drive sync helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reconciles push / pull / noop decisions accurately', () => {
    const base = mergeConfig(DEFAULT_CONFIG);
    const localOld = { ...base, updatedAt: 100 };
    const localNew = { ...base, updatedAt: 200 };
    const remoteMid = { ...base, updatedAt: 150 };

    expect(reconcileSync({ localConfig: localOld, remoteConfig: null, lastSyncedAt: null })).toBe('push');
    expect(reconcileSync({ localConfig: localNew, remoteConfig: remoteMid, lastSyncedAt: null })).toBe('pull');
    expect(reconcileSync({ localConfig: localOld, remoteConfig: remoteMid, lastSyncedAt: 90 })).toBe('pull');
    expect(reconcileSync({ localConfig: localNew, remoteConfig: remoteMid, lastSyncedAt: 90 })).toBe('push');
    expect(reconcileSync({ localConfig: remoteMid, remoteConfig: remoteMid, lastSyncedAt: 150 })).toBe('noop');
  });

  it('looks up config file metadata in Drive API v3', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          files: [{ id: 'file-1', name: 'qingyi-config.json', modifiedTime: '2026-12-28T00:00:00Z' }],
        }),
        { status: 200 },
      ),
    );
    const found = await findConfigFile('tok-1');
    expect(found?.id).toBe('file-1');
    expect(String(fetchMock.mock.calls[0][0])).toContain('qingyi-config.json');
  });

  it('uses POST to create and PATCH to update existing config file', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'new-id', name: 'qingyi-config.json' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'old-id', name: 'qingyi-config.json' }), { status: 200 }));

    const cfg = mergeConfig({ targetLang: 'zh-CN', updatedAt: 123 });
    const created = await uploadConfigFile('tok', cfg, null, { enabled: false, passphrase: '' });
    expect(created.id).toBe('new-id');
    expect(fetchMock.mock.calls[0][1]?.method).toBe('POST');

    const updated = await uploadConfigFile('tok', cfg, 'old-id', { enabled: false, passphrase: '' });
    expect(updated.id).toBe('old-id');
    expect(fetchMock.mock.calls[1][1]?.method).toBe('PATCH');
  });

  it('downloads and decrypts both plain and encrypted Drive configs', async () => {
    const plainCfg = mergeConfig({ targetLang: 'ja', updatedAt: 42 });
    const encryptedEnvelope = await encryptJson(JSON.stringify(plainCfg), 'sync-pass');

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify(plainCfg), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(encryptedEnvelope), { status: 200 }));

    const resPlain = await downloadConfigFile('tok', 'f1', '');
    expect(resPlain.targetLang).toBe('ja');

    const resEnc = await downloadConfigFile('tok', 'f2', 'sync-pass');
    expect(resEnc.targetLang).toBe('ja');
    expect(resEnc.updatedAt).toBe(42);
  });
});
