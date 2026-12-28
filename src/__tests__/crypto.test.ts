import { describe, expect, it } from 'vitest';
import { decryptJson, encryptJson, isEncryptedEnvelope } from '../shared/crypto';

describe('AES-GCM sync encryption', () => {
  it('round-trips JSON payload cleanly with matching passphrase', async () => {
    const payload = JSON.stringify({ apiKey: 'sk-secret-123', targetLang: 'zh-CN' });
    const envelope = await encryptJson(payload, 'my-strong-passphrase');
    expect(isEncryptedEnvelope(envelope)).toBe(true);
    expect(envelope.ciphertext).not.toContain('sk-secret-123');

    const decrypted = await decryptJson(envelope, 'my-strong-passphrase');
    expect(decrypted).toBe(payload);
  });

  it('rejects decryption when passphrase is wrong', async () => {
    const envelope = await encryptJson('{"ok":true}', 'correct-password');
    await expect(decryptJson(envelope, 'wrong-password')).rejects.toThrow('加密密码错误');
  });
});
