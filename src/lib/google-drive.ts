import { ApiError } from './http';
import { prisma } from './db';
import { readBackupFile } from './backup';

export const GOOGLE_DRIVE_STATE_COOKIE = 'zv_google_drive_state';
const SETTING_KEY = 'google_drive_auth';
const SCOPES = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile';

interface StoredAuth {
  refreshToken: string;
  accountName: string | null;
  accountEmail: string | null;
  connectedAt: string | null;
  viaEnv: boolean;
  folderId: string | null;
}

interface UploadResult {
  fileName: string;
  sizeBytes: number;
  webUrl: string | null;
  verified: boolean;
}

let tokenCache: { refreshToken: string; accessToken: string; expiresAt: number } | null = null;

const AUTH_BASE = 'https://accounts.google.com';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API_BASE = 'https://www.googleapis.com';

export function googleDriveConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

export function googleDriveRedirectUri(): string {
  const base = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
  return process.env.GOOGLE_REDIRECT_URI?.trim() || `${base}/api/google-drive/callback`;
}

export function googleDriveFolder(): string {
  const clean = (process.env.GOOGLE_DRIVE_FOLDER?.trim() || 'Zivbelle Backups').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean || 'Zivbelle Backups';
}

export function googleDriveAuthorizeUrl(state: string): string {
  const url = new URL(`${AUTH_BASE}/o/oauth2/v2/auth`);
  url.searchParams.set('client_id', process.env.GOOGLE_CLIENT_ID?.trim() ?? '');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', googleDriveRedirectUri());
  url.searchParams.set('scope', SCOPES);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('state', state);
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
      folderId: typeof raw.folderId === 'string' ? raw.folderId : null,
    };
  }
  const envToken = process.env.GOOGLE_REFRESH_TOKEN?.trim();
  if (envToken) return { refreshToken: envToken, accountName: null, accountEmail: null, connectedAt: null, viaEnv: true, folderId: null };
  return null;
}

async function requestToken(params: Record<string, string>, action: string) {
  if (!googleDriveConfigured()) {
    throw new ApiError(422, 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the server .env first.', 'GOOGLE_DRIVE_NOT_CONFIGURED');
  }
  let res: Response;
  try {
    res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
        client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
        ...params,
      }).toString(),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new ApiError(502, `Could not reach Google to ${action}. Check the server internet connection and try again.`, 'GOOGLE_DRIVE_UNAVAILABLE');
  }
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || data.error || !data.access_token) {
    const detail = data.error_description || data.error || `HTTP ${res.status}`;
    throw new ApiError(502, `Google sign-in failed while trying to ${action}: ${String(detail).slice(0, 200)}`, 'GOOGLE_DRIVE_AUTH_FAILED');
  }
  return data;
}

async function getAccessToken(): Promise<string> {
  const auth = await readStoredAuth();
  if (!auth) {
    throw new ApiError(422, 'Google Drive is not connected. Open Users & Settings → Backup & restore and connect Google Drive.', 'GOOGLE_DRIVE_NOT_CONNECTED');
  }
  if (tokenCache && tokenCache.refreshToken === auth.refreshToken && tokenCache.expiresAt - 60000 > Date.now()) {
    return tokenCache.accessToken;
  }
  const token = await requestToken({
    grant_type: 'refresh_token',
    refresh_token: auth.refreshToken,
  }, 'sign in to Google Drive');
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

async function ensureFolder(accessToken: string, folderName: string, existingId: string | null): Promise<string> {
  if (existingId) return existingId;
  // search
  const q = encodeURIComponent(`name='${folderName.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const searchUrl = `${API_BASE}/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=10`;
  const res = await fetch(searchUrl, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(20000) });
  if (res.ok) {
    const data = (await res.json().catch(() => ({}))) as { files?: { id: string }[] };
    if (data.files && data.files.length > 0) return data.files[0].id;
  }
  // create
  const createRes = await fetch(`${API_BASE}/drive/v3/files`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: folderName, mimeType: 'application/vnd.google-apps.folder' }),
    signal: AbortSignal.timeout(20000),
  });
  const created = (await createRes.json().catch(() => ({}))) as { id?: string };
  if (!createRes.ok || !created.id) {
    throw new ApiError(502, 'Could not create Google Drive folder.', 'GOOGLE_DRIVE_FOLDER_FAILED');
  }
  return created.id;
}

export async function getGoogleDriveStatus() {
  const missing: string[] = [];
  if (!process.env.GOOGLE_CLIENT_ID?.trim()) missing.push('GOOGLE_CLIENT_ID');
  if (!process.env.GOOGLE_CLIENT_SECRET?.trim()) missing.push('GOOGLE_CLIENT_SECRET');
  const auth = await readStoredAuth();
  return {
    configured: missing.length === 0,
    missing,
    connected: Boolean(auth),
    viaEnvToken: Boolean(auth?.viaEnv),
    accountName: auth?.accountName ?? null,
    accountEmail: auth?.accountEmail ?? null,
    connectedAt: auth?.connectedAt ?? null,
    folder: googleDriveFolder(),
    redirectUri: googleDriveRedirectUri(),
  };
}

export async function completeGoogleDriveConnect(code: string, userId?: string) {
  const token = await requestToken({
    grant_type: 'authorization_code',
    code,
    redirect_uri: googleDriveRedirectUri(),
  }, 'finish the Google Drive connection');
  if (!token.refresh_token) {
    throw new ApiError(502, 'Google did not return a refresh token. Try reconnecting with consent.', 'GOOGLE_DRIVE_NO_REFRESH_TOKEN');
  }
  let accountName: string | null = null;
  let accountEmail: string | null = null;
  try {
    const res = await fetch(`${API_BASE}/oauth2/v2/userinfo`, {
      headers: { Authorization: `Bearer ${token.access_token}` },
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const me = (await res.json()) as { name?: string; email?: string };
      accountName = me.name ?? null;
      accountEmail = me.email ?? null;
    }
  } catch {
    // optional
  }
  const connectedAt = new Date().toISOString();
  const folderId = await ensureFolder(token.access_token!, googleDriveFolder(), null);
  const value = { refreshToken: token.refresh_token, accountName, accountEmail, connectedAt, folderId };
  await prisma.setting.upsert({
    where: { key: SETTING_KEY },
    create: { key: SETTING_KEY, value, updatedById: userId ?? null },
    update: { value, updatedById: userId ?? null },
  });
  tokenCache = { refreshToken: token.refresh_token, accessToken: token.access_token!, expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000 };
  return { accountName, accountEmail, connectedAt, folder: googleDriveFolder() };
}

export async function uploadBackupToGoogleDrive(fileName: string): Promise<UploadResult> {
  const BACKUP_NAME = /^backup-[0-9TZ-]+\.json$/;
  if (!BACKUP_NAME.test(fileName)) {
    throw new ApiError(422, 'Backup file name is not valid.', 'INVALID_BACKUP_NAME');
  }
  if (!googleDriveConfigured()) {
    throw new ApiError(422, 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the server .env first.', 'GOOGLE_DRIVE_NOT_CONFIGURED');
  }
  let content: string;
  try {
    content = await readBackupFile(fileName);
  } catch {
    throw new ApiError(404, 'Backup file not found.', 'BACKUP_NOT_FOUND');
  }
  const auth = await readStoredAuth();
  const accessToken = await getAccessToken();
  const folderId = await ensureFolder(accessToken, googleDriveFolder(), auth?.folderId ?? null);

  const boundary = '-------314159265358979323846';
  const metadata = { name: fileName, parents: [folderId], mimeType: 'application/json' };
  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) + '\r\n' +
    `--${boundary}\r\n` +
    'Content-Type: application/json\r\n\r\n' +
    content + '\r\n' +
    `--${boundary}--`;

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,size`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    throw new ApiError(502, 'Could not reach Google Drive. Check the server internet connection.', 'GOOGLE_DRIVE_UNAVAILABLE');
  }
  const data = (await res.json().catch(() => ({}))) as { id?: string; name?: string; size?: string; webViewLink?: string; error?: { message?: string } };
  if (!res.ok || !data.id) {
    const detail = data.error?.message || `HTTP ${res.status}`;
    throw new ApiError(502, `Google Drive upload failed: ${String(detail).slice(0, 200)}`, 'GOOGLE_DRIVE_UPLOAD_FAILED');
  }
  const remoteSize = data.size ? Number(data.size) : Buffer.byteLength(content);
  if (remoteSize !== Buffer.byteLength(content)) {
    throw new ApiError(502, 'Google Drive upload verification failed: size mismatch.', 'GOOGLE_DRIVE_VERIFY_FAILED');
  }
  return {
    fileName: data.name || fileName,
    sizeBytes: remoteSize,
    webUrl: data.webViewLink || null,
    verified: true,
  };
}

export interface GoogleDriveFile {
  name: string;
  size: number | null;
  webUrl: string | null;
}

export async function listGoogleDriveFiles(): Promise<GoogleDriveFile[]> {
  if (!googleDriveConfigured()) return [];
  let auth: StoredAuth | null;
  try { auth = await readStoredAuth(); } catch { return []; }
  if (!auth) return [];
  let accessToken: string;
  try { accessToken = await getAccessToken(); } catch { return []; }
  const folderId = await ensureFolder(accessToken, googleDriveFolder(), auth.folderId);
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  const url = `${API_BASE}/drive/v3/files?q=${q}&fields=files(id,name,size,webViewLink)&pageSize=1000`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(30000) });
  } catch {
    return [];
  }
  if (!res.ok) return [];
  const data = (await res.json().catch(() => ({}))) as { files?: { name?: string; size?: string; webViewLink?: string }[] };
  const files: GoogleDriveFile[] = [];
  for (const item of data.files ?? []) {
    if (typeof item.name !== 'string') continue;
    files.push({ name: item.name, size: item.size ? Number(item.size) : null, webUrl: item.webViewLink ?? null });
  }
  return files;
}

export async function downloadBackupFromGoogleDrive(fileName: string): Promise<string> {
  const BACKUP_NAME = /^backup-[0-9TZ-]+\.json$/;
  if (!BACKUP_NAME.test(fileName)) throw new ApiError(422, 'Backup file name is not valid.', 'INVALID_BACKUP_NAME');
  if (!googleDriveConfigured()) throw new ApiError(422, 'Google Drive is not configured.', 'GOOGLE_DRIVE_NOT_CONFIGURED');
  const auth = await readStoredAuth();
  const accessToken = await getAccessToken();
  const folderId = await ensureFolder(accessToken, googleDriveFolder(), auth?.folderId ?? null);
  const q = encodeURIComponent(`name='${fileName.replace(/'/g, "\\'")}' and '${folderId}' in parents and trashed=false`);
  const searchUrl = `${API_BASE}/drive/v3/files?q=${q}&fields=files(id)&pageSize=5`;
  const searchRes = await fetch(searchUrl, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(20000) });
  const searchData = (await searchRes.json().catch(() => ({}))) as { files?: { id: string }[] };
  const id = searchData.files?.[0]?.id;
  if (!id) throw new ApiError(404, 'Backup file not found.', 'BACKUP_NOT_FOUND');
  const res = await fetch(`${API_BASE}/drive/v3/files/${id}?alt=media`, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new ApiError(502, `Google Drive download failed: HTTP ${res.status}`, 'GOOGLE_DRIVE_DOWNLOAD_FAILED');
  return await res.text();
}

export async function disconnectGoogleDrive() {
  await prisma.setting.deleteMany({ where: { key: SETTING_KEY } });
  tokenCache = null;
  const envToken = Boolean(process.env.GOOGLE_REFRESH_TOKEN?.trim());
  return { viaEnvToken: envToken };
}