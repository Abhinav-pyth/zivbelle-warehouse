import { ApiError } from './http';
import { prisma } from './db';
import { readBackupFile } from './backup';

export const ONEDRIVE_STATE_COOKIE = 'zv_onedrive_state';
const SETTING_KEY = 'onedrive_auth';
const SCOPES = 'offline_access Files.ReadWrite User.Read';
const BACKUP_NAME = /^backup-[0-9TZ-]+\.json$/;

interface StoredAuth {
  refreshToken: string;
  accountName: string | null;
  accountEmail: string | null;
  connectedAt: string | null;
  viaEnv: boolean;
}

interface UploadResult {
  fileName: string;
  sizeBytes: number;
  webUrl: string | null;
  verified: boolean;
}

let tokenCache: { refreshToken: string; accessToken: string; expiresAt: number } | null = null;

function authBase() {
  return (process.env.ONEDRIVE_AUTH_BASE || 'https://login.microsoftonline.com').replace(/\/+$/, '');
}

function graphBase() {
  return (process.env.ONEDRIVE_GRAPH_BASE || 'https://graph.microsoft.com/v1.0').replace(/\/+$/, '');
}

function tenant() {
  return process.env.ONEDRIVE_TENANT_ID?.trim() || 'common';
}

export function onedriveConfigured(): boolean {
  return Boolean(process.env.ONEDRIVE_CLIENT_ID?.trim() && process.env.ONEDRIVE_CLIENT_SECRET?.trim());
}

export function onedriveRedirectUri(): string {
  const base = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
  return process.env.ONEDRIVE_REDIRECT_URI?.trim() || `${base}/api/onedrive/callback`;
}

export function onedriveFolder(): string {
  const clean = (process.env.ONEDRIVE_FOLDER?.trim() || 'Zivbelle Backups').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean || 'Zivbelle Backups';
}

export function onedriveAuthorizeUrl(state: string): string {
  const url = new URL(`${authBase()}/${tenant()}/oauth2/v2.0/authorize`);
  url.searchParams.set('client_id', process.env.ONEDRIVE_CLIENT_ID?.trim() ?? '');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', onedriveRedirectUri());
  url.searchParams.set('response_mode', 'query');
  url.searchParams.set('scope', SCOPES);
  url.searchParams.set('state', state);
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

async function readStoredAuth(): Promise<StoredAuth | null> {
  const row = await prisma.setting.findUnique({ where: { key: SETTING_KEY } });
  const raw = (row?.value ?? null) as Partial<StoredAuth> | null;
  if (raw && typeof raw.refreshToken === 'string' && raw.refreshToken) {
    return {
      refreshToken: raw.refreshToken,
      accountName: typeof raw.accountName === 'string' ? raw.accountName : null,
      accountEmail: typeof raw.accountEmail === 'string' ? raw.accountEmail : null,
      connectedAt: typeof raw.connectedAt === 'string' ? raw.connectedAt : null,
      viaEnv: false,
    };
  }
  const envToken = process.env.ONEDRIVE_REFRESH_TOKEN?.trim();
  if (envToken) return { refreshToken: envToken, accountName: null, accountEmail: null, connectedAt: null, viaEnv: true };
  return null;
}

async function requestToken(params: Record<string, string>, action: string) {
  if (!onedriveConfigured()) {
    throw new ApiError(422, 'Set ONEDRIVE_CLIENT_ID and ONEDRIVE_CLIENT_SECRET in the server .env first.', 'ONEDRIVE_NOT_CONFIGURED');
  }
  let res: Response;
  try {
    res = await fetch(`${authBase()}/${tenant()}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.ONEDRIVE_CLIENT_ID!.trim(),
        client_secret: process.env.ONEDRIVE_CLIENT_SECRET!.trim(),
        ...params,
      }).toString(),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new ApiError(502, `Could not reach Microsoft to ${action}. Check the server internet connection and try again.`, 'ONEDRIVE_UNAVAILABLE');
  }
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || data.error || !data.access_token) {
    const detail = data.error_description || data.error || `HTTP ${res.status}`;
    throw new ApiError(502, `Microsoft sign-in failed while trying to ${action}: ${String(detail).slice(0, 200)}`, 'ONEDRIVE_AUTH_FAILED');
  }
  return data;
}

export async function getOnedriveStatus() {
  const missing: string[] = [];
  if (!process.env.ONEDRIVE_CLIENT_ID?.trim()) missing.push('ONEDRIVE_CLIENT_ID');
  if (!process.env.ONEDRIVE_CLIENT_SECRET?.trim()) missing.push('ONEDRIVE_CLIENT_SECRET');
  const auth = await readStoredAuth();
  return {
    configured: missing.length === 0,
    missing,
    connected: Boolean(auth),
    viaEnvToken: Boolean(auth?.viaEnv),
    accountName: auth?.accountName ?? null,
    accountEmail: auth?.accountEmail ?? null,
    connectedAt: auth?.connectedAt ?? null,
    folder: onedriveFolder(),
    redirectUri: onedriveRedirectUri(),
  };
}

export async function completeOnedriveConnect(code: string, userId?: string) {
  const token = await requestToken({
    grant_type: 'authorization_code',
    code,
    redirect_uri: onedriveRedirectUri(),
    scope: SCOPES,
  }, 'finish the OneDrive connection');
  if (!token.refresh_token) {
    throw new ApiError(502, 'Microsoft did not return a refresh token. Check that the app allows offline_access and try again.', 'ONEDRIVE_NO_REFRESH_TOKEN');
  }
  let accountName: string | null = null;
  let accountEmail: string | null = null;
  try {
    const res = await fetch(`${graphBase()}/me?$select=displayName,userPrincipalName,mail`, {
      headers: { Authorization: `Bearer ${token.access_token}` },
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const me = (await res.json()) as { displayName?: string; userPrincipalName?: string; mail?: string };
      accountName = me.displayName ?? null;
      accountEmail = me.mail || me.userPrincipalName || null;
    }
  } catch {
    // The account label is optional. The connection still works without it.
  }
  const connectedAt = new Date().toISOString();
  const value = { refreshToken: token.refresh_token, accountName, accountEmail, connectedAt };
  await prisma.setting.upsert({
    where: { key: SETTING_KEY },
    create: { key: SETTING_KEY, value, updatedById: userId ?? null },
    update: { value, updatedById: userId ?? null },
  });
  tokenCache = { refreshToken: token.refresh_token, accessToken: token.access_token!, expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000 };
  return { accountName, accountEmail, connectedAt, folder: onedriveFolder() };
}

async function getAccessToken(): Promise<string> {
  const auth = await readStoredAuth();
  if (!auth) {
    throw new ApiError(422, 'OneDrive is not connected. Open Users & Settings → Backup & restore and connect OneDrive.', 'ONEDRIVE_NOT_CONNECTED');
  }
  if (tokenCache && tokenCache.refreshToken === auth.refreshToken && tokenCache.expiresAt - 60000 > Date.now()) {
    return tokenCache.accessToken;
  }
  const token = await requestToken({
    grant_type: 'refresh_token',
    refresh_token: auth.refreshToken,
    scope: SCOPES,
  }, 'sign in to OneDrive');
  const rotated = token.refresh_token;
  if (rotated && !auth.viaEnv) {
    const row = await prisma.setting.findUnique({ where: { key: SETTING_KEY } });
    const current = (row?.value ?? {}) as Record<string, unknown>;
    await prisma.setting.upsert({
      where: { key: SETTING_KEY },
      create: { key: SETTING_KEY, value: { ...current, refreshToken: rotated } },
      update: { value: { ...current, refreshToken: rotated } },
    });
  }
  tokenCache = { refreshToken: rotated || auth.refreshToken, accessToken: token.access_token!, expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000 };
  return token.access_token!;
}

export async function uploadBackupToOneDrive(fileName: string): Promise<UploadResult> {
  if (!BACKUP_NAME.test(fileName)) {
    throw new ApiError(422, 'Backup file name is not valid.', 'INVALID_BACKUP_NAME');
  }
  if (!onedriveConfigured()) {
    throw new ApiError(422, 'Set ONEDRIVE_CLIENT_ID and ONEDRIVE_CLIENT_SECRET in the server .env first.', 'ONEDRIVE_NOT_CONFIGURED');
  }
  let content: string;
  try {
    content = await readBackupFile(fileName);
  } catch {
    throw new ApiError(404, 'Backup file not found.', 'BACKUP_NOT_FOUND');
  }
  const accessToken = await getAccessToken();
  const folder = encodeURIComponent(onedriveFolder());
  const name = encodeURIComponent(fileName);
  const url = `${graphBase()}/me/drive/root:/${folder}/${name}:/content`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: content,
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new ApiError(502, 'Could not reach OneDrive. Check the server internet connection and try again.', 'ONEDRIVE_UNAVAILABLE');
  }
  const data = (await res.json().catch(() => ({}))) as { name?: string; size?: number; webUrl?: string; error?: { message?: string } };
  if (!res.ok) {
    const detail = data.error?.message || `HTTP ${res.status}`;
    throw new ApiError(502, `OneDrive upload failed: ${String(detail).slice(0, 200)}`, 'ONEDRIVE_UPLOAD_FAILED');
  }
  const remoteSize = data.size ?? Buffer.byteLength(content);
  if (remoteSize !== Buffer.byteLength(content)) {
    throw new ApiError(502, 'OneDrive upload verification failed: size mismatch.', 'ONEDRIVE_VERIFY_FAILED');
  }
  return {
    fileName: data.name || fileName,
    sizeBytes: remoteSize,
    webUrl: data.webUrl || null,
    verified: true,
  };
}

export async function listBackupsOneDrive(): Promise<string[]> {
  if (!onedriveConfigured()) return [];
  let auth: StoredAuth | null;
  try { auth = await readStoredAuth(); } catch { return []; }
  if (!auth) return [];
  let accessToken: string;
  try { accessToken = await getAccessToken(); } catch { return []; }
  const folder = encodeURIComponent(onedriveFolder());
  const url = `${graphBase()}/me/drive/root:/${folder}:/children?$select=name&$top=1000`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(30000) });
  } catch {
    return [];
  }
  if (!res.ok) return [];
  const data = (await res.json().catch(() => ({}))) as { value?: { name?: string }[] };
  const names = (data.value ?? []).map((item) => item.name).filter((name): name is string => typeof name === 'string' && BACKUP_NAME.test(name));
  return [...new Set(names)];
}

export async function downloadBackupFromOneDrive(fileName: string): Promise<string> {
  if (!BACKUP_NAME.test(fileName)) throw new ApiError(422, 'Backup file name is not valid.', 'INVALID_BACKUP_NAME');
  if (!onedriveConfigured()) throw new ApiError(422, 'OneDrive is not configured.', 'ONEDRIVE_NOT_CONFIGURED');
  const accessToken = await getAccessToken();
  const folder = encodeURIComponent(onedriveFolder());
  const name = encodeURIComponent(fileName);
  const url = `${graphBase()}/me/drive/root:/${folder}/${name}:/content`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(120000) });
  } catch {
    throw new ApiError(502, 'Could not reach OneDrive.', 'ONEDRIVE_UNAVAILABLE');
  }
  if (!res.ok) throw new ApiError(502, `OneDrive download failed: HTTP ${res.status}`, 'ONEDRIVE_DOWNLOAD_FAILED');
  return await res.text();
}

export async function disconnectOnedrive() {
  await prisma.setting.deleteMany({ where: { key: SETTING_KEY } });
  tokenCache = null;
  const envToken = Boolean(process.env.ONEDRIVE_REFRESH_TOKEN?.trim());
  return { viaEnvToken: envToken };
}
