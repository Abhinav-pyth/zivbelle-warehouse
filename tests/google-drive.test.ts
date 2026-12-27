import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { backupDir, createBackup } from '@/lib/backup';
import { resetDatabase, seedBase, type Fixture } from './helpers';
import {
  completeGoogleDriveConnect,
  disconnectGoogleDrive,
  downloadBackupFromGoogleDrive,
  getGoogleDriveStatus,
  googleDriveAuthorizeUrl,
  listGoogleDriveFiles,
  uploadBackupToGoogleDrive,
} from '@/lib/google-drive';

let fx: Fixture;
const ENV_KEYS = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'APP_URL'] as const;
const savedEnv: Record<string, string | undefined> = {};

const uploadedFiles = new Map<string, string>();
const fileIds = new Map<string, string>();
const downloadedContent = new Map<string, string>();
let lastUpload: { url: string; method: string; auth: string | undefined; body: string } | null = null;
const folderId = 'folder-1';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const originalFetch = global.fetch;
beforeAll(() => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  process.env.GOOGLE_CLIENT_ID = 'cid';
  process.env.GOOGLE_CLIENT_SECRET = 'sec';
  process.env.APP_URL = 'http://localhost:3000';

  global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = (init?.headers ?? {}) as Record<string, string>;

    if (url.includes('/token')) {
      const body = typeof init?.body === 'string' ? init.body : '';
      const params = new URLSearchParams(body);
      if (params.get('grant_type') === 'authorization_code' && params.get('code') === 'good-code') {
        return jsonResponse({ access_token: 'access-code', refresh_token: 'refresh-1', expires_in: 3600 });
      }
      if (params.get('grant_type') === 'refresh_token' && params.get('refresh_token') === 'refresh-1') {
        return jsonResponse({ access_token: 'access-refreshed', expires_in: 3600 });
      }
      return jsonResponse({ error: 'invalid_grant', error_description: 'The code is not valid.' }, 400);
    }

    if (url.includes('/userinfo')) {
      return jsonResponse({ name: 'Backup User', email: 'backup@example.com' });
    }

    if (url.includes('/upload/drive/v3/files')) {
      const body = typeof init?.body === 'string' ? init.body : '';
      const metaMatch = body.match(/\{[^}]*\}/);
      let fileName = 'backup.json';
      if (metaMatch) {
        try { fileName = (JSON.parse(metaMatch[0]) as { name?: string }).name ?? fileName; } catch { /* ignore */ }
      }
      const contentMatch = body.match(/\{"version":1[\s\S]*\}/);
      const content = contentMatch ? contentMatch[0] : '';
      const id = `file-${fileName}`;
      uploadedFiles.set(fileName, content);
      fileIds.set(fileName, id);
      downloadedContent.set(id, content);
      lastUpload = { url, method, auth: headers.Authorization ?? headers.authorization, body };
      return jsonResponse({ id, name: fileName, size: String(Buffer.byteLength(content)), webViewLink: `https://drive.example/${fileName}` });
    }

    if (url.includes('/drive/v3/files')) {
      const u = new URL(url);
      if (u.searchParams.get('alt') === 'media') {
        const id = decodeURIComponent(url.split('/files/')[1].split('?')[0]);
        const content = downloadedContent.get(id) ?? '';
        return new Response(content, { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      const q = decodeURIComponent(u.searchParams.get('q') ?? '');
      if (q.includes("mimeType='application/vnd.google-apps.folder'")) {
        return jsonResponse({ files: [{ id: folderId, name: 'Zivbelle Backups' }] });
      }

      const nameMatch = q.match(/name='([^']+)'/);
      if (q.includes('in parents')) {
        if (nameMatch) {
          const name = nameMatch[1];
          const id = fileIds.get(name);
          if (id) {
            return jsonResponse({ files: [{ id, name, size: String(Buffer.byteLength(uploadedFiles.get(name) ?? '')), webViewLink: `https://drive.example/${name}` }] });
          }
          return jsonResponse({ files: [] });
        }
        const files = [...uploadedFiles.keys()].map((name) => ({
          id: fileIds.get(name),
          name,
          size: String(Buffer.byteLength(uploadedFiles.get(name) ?? '')),
          webViewLink: `https://drive.example/${name}`,
        }));
        return jsonResponse({ files });
      }

      return jsonResponse({ files: [] });
    }

    return new Response('not found', { status: 404 });
  }) as typeof fetch;
});

afterAll(async () => {
  global.fetch = originalFetch;
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
  uploadedFiles.clear();
  fileIds.clear();
  downloadedContent.clear();
  lastUpload = null;
  await disconnectGoogleDrive();
});

describe('google drive backup upload', () => {
  it('shows a configured but not connected status and builds the sign-in URL', async () => {
    const status = await getGoogleDriveStatus();
    expect(status.configured).toBe(true);
    expect(status.connected).toBe(false);
    expect(status.missing).toEqual([]);
    const url = new URL(googleDriveAuthorizeUrl('state-123'));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe('cid');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/google-drive/callback');
    expect(url.searchParams.get('scope')).toContain('drive.file');
    expect(url.searchParams.get('state')).toBe('state-123');
  });

  it('reports missing setup when client credentials are not set', async () => {
    const id = process.env.GOOGLE_CLIENT_ID;
    const secret = process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    try {
      const status = await getGoogleDriveStatus();
      expect(status.configured).toBe(false);
      expect(status.missing).toEqual(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']);
      await expect(uploadBackupToGoogleDrive('backup-2026-01-01T00-00-00-000Z.json')).rejects.toThrow();
    } finally {
      process.env.GOOGLE_CLIENT_ID = id;
      process.env.GOOGLE_CLIENT_SECRET = secret;
    }
  });

  it('connects an account, uploads a backup, lists and downloads it, then disconnects', async () => {
    const connected = await completeGoogleDriveConnect('good-code', fx.admin.id);
    expect(connected.accountEmail).toBe('backup@example.com');
    expect(connected.folder).toBe('Zivbelle Backups');
    expect((await getGoogleDriveStatus()).connected).toBe(true);

    const backup = await createBackup();
    const upload = await uploadBackupToGoogleDrive(backup.fileName);
    expect(upload.fileName).toBe(backup.fileName);
    expect(upload.webUrl).toContain(backup.fileName);
    expect(lastUpload?.method).toBe('POST');
    expect(lastUpload?.auth).toBe('Bearer access-code');
    expect(lastUpload?.url).toContain('/upload/drive/v3/files');

    const files = await listGoogleDriveFiles();
    expect(files.map((f) => f.name)).toContain(backup.fileName);

    const downloaded = await downloadBackupFromGoogleDrive(backup.fileName);
    expect(typeof downloaded).toBe('string');
    expect(downloaded).toContain('"version":1');

    await disconnectGoogleDrive();
    const status = await getGoogleDriveStatus();
    expect(status.connected).toBe(false);
    await expect(uploadBackupToGoogleDrive(backup.fileName)).rejects.toThrow();
  });

  it('rejects a bad approval code and an invalid backup file name', async () => {
    await expect(completeGoogleDriveConnect('bad-code', fx.admin.id)).rejects.toThrow();
    await expect(uploadBackupToGoogleDrive('../secret.json')).rejects.toThrow();
  });
});