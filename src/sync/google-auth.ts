import { getSyncState, saveSyncState } from '../shared/storage';

const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

function hasManifestOAuth2(): boolean {
  try {
    const manifest = chrome.runtime.getManifest();
    return Boolean(manifest.oauth2?.client_id);
  } catch {
    return false;
  }
}

function randomState(): string {
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function parseFragmentParams(urlStr: string): Record<string, string> {
  const hashIdx = urlStr.indexOf('#');
  if (hashIdx === -1) return {};
  const params = new URLSearchParams(urlStr.slice(hashIdx + 1));
  const out: Record<string, string> = {};
  params.forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

async function getTokenViaManifest(interactive: boolean): Promise<{ token: string; expiresAt: number }> {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, (tokenResult) => {
      if (chrome.runtime.lastError) {
        return reject(new Error(chrome.runtime.lastError.message || 'Google 授权失败'));
      }
      const raw = tokenResult as string | { token?: string } | undefined;
      const token = typeof raw === 'string' ? raw : raw?.token;
      if (!token) {
        return reject(new Error('未获取到 Google 访问令牌'));
      }
      // Chrome manages expiry for getAuthToken; cache for 50 minutes locally
      resolve({ token, expiresAt: Date.now() + 50 * 60 * 1000 });
    });
  });
}

async function getTokenViaWebAuthFlow(
  clientId: string,
  interactive: boolean,
): Promise<{ token: string; expiresAt: number }> {
  const trimmedId = clientId.trim();
  if (!trimmedId) {
    throw new Error('请先填写 Google OAuth Client ID');
  }

  const redirectUri = chrome.identity.getRedirectURL();
  const state = randomState();
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', trimmedId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'token');
  authUrl.searchParams.set('scope', SCOPES);
  authUrl.searchParams.set('include_granted_scopes', 'true');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('prompt', interactive ? 'select_account' : 'none');

  const responseUrl = await new Promise<string>((resolve, reject) => {
    chrome.identity.launchWebAuthFlow(
      { url: authUrl.toString(), interactive },
      (redirectedTo) => {
        if (chrome.runtime.lastError) {
          return reject(new Error(chrome.runtime.lastError.message || 'Google 授权窗口已取消或失败'));
        }
        if (!redirectedTo) {
          return reject(new Error('未收到 Google 授权回调'));
        }
        resolve(redirectedTo);
      },
    );
  });

  const params = parseFragmentParams(responseUrl);
  if (params.error) {
    throw new Error(`Google 授权失败：${params.error_description || params.error}`);
  }
  if (params.state !== state) {
    throw new Error('Google 授权校验失败（state 不匹配）');
  }
  if (!params.access_token) {
    throw new Error('Google 未返回 access_token');
  }

  const expiresInSec = Number.parseInt(params.expires_in || '3600', 10);
  const expiresAt = Date.now() + Math.max(60, expiresInSec - 30) * 1000;
  return { token: params.access_token, expiresAt };
}

export async function getValidAccessToken(options: {
  interactive: boolean;
  clientIdOverride?: string;
}): Promise<string> {
  const syncState = await getSyncState();
  const clientId = (options.clientIdOverride ?? syncState.googleClientId).trim();

  // Reuse cached token if valid (> 60s remaining)
  if (syncState.accessToken && syncState.tokenExpiresAt > Date.now() + 60_000) {
    return syncState.accessToken;
  }

  let acquired: { token: string; expiresAt: number };
  if (hasManifestOAuth2() && !clientId) {
    acquired = await getTokenViaManifest(options.interactive);
  } else {
    try {
      // Always try silent refresh first before prompting the user
      acquired = await getTokenViaWebAuthFlow(clientId, false);
    } catch (silentErr) {
      if (!options.interactive) {
        throw new Error('Google 登录授权已过期，请在设置中点击「重新同步 / 重新连接」');
      }
      if (silentErr instanceof Error && silentErr.message.includes('Client ID')) {
        throw silentErr;
      }
      acquired = await getTokenViaWebAuthFlow(clientId, true);
    }
  }

  await saveSyncState({
    accessToken: acquired.token,
    tokenExpiresAt: acquired.expiresAt,
    ...(options.clientIdOverride ? { googleClientId: clientId } : {}),
  });

  return acquired.token;
}

export async function fetchUserEmail(token: string): Promise<string> {
  try {
    const resp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      const data = (await resp.json()) as { email?: string };
      if (data.email) return data.email;
    }
  } catch {
    // Fallback below
  }

  try {
    const resp = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      const data = (await resp.json()) as { user?: { emailAddress?: string } };
      if (data.user?.emailAddress) return data.user.emailAddress;
    }
  } catch {
    // Ignore
  }

  return '';
}

export async function revokeToken(token: string | null): Promise<void> {
  if (!token) return;

  if (hasManifestOAuth2()) {
    await new Promise<void>((resolve) => {
      chrome.identity.removeCachedAuthToken({ token }, () => resolve());
    });
  }

  try {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
  } catch {
    // Best-effort revoke
  }
}
