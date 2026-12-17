import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/lib/db';
import { backupDir, createBackup, readBackupFile } from '@/lib/backup';
import { createContact, deleteContact, listContacts, updateContact } from '@/lib/contacts';
import {
  completeOnedriveConnect, disconnectOnedrive, getOnedriveStatus, onedriveAuthorizeUrl, uploadBackupToOneDrive,
} from '@/lib/onedrive';
import { expectApiError, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;
const createdBackups: string[] = [];
let server: Server;
let mockBase = '';
let lastUpload: { url: string; method: string; auth: string; body: string } | null = null;
const ENV_KEYS = [
  'ONEDRIVE_CLIENT_ID', 'ONEDRIVE_CLIENT_SECRET', 'ONEDRIVE_TENANT_ID', 'ONEDRIVE_AUTH_BASE',
  'ONEDRIVE_GRAPH_BASE', 'ONEDRIVE_REDIRECT_URI', 'ONEDRIVE_FOLDER', 'ONEDRIVE_REFRESH_TOKEN',
] as const;
const savedEnv: Record<string, string | undefined> = {};

beforeAll(async () => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const url = req.url ?? '';
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'POST' && url === '/tenant/oauth2/v2.0/token') {
        const params = new URLSearchParams(body);
        const grant = params.get('grant_type');
        if (grant === 'authorization_code' && params.get('code') === 'good-code') {
          res.end(JSON.stringify({ access_token: 'access-code', refresh_token: 'refresh-1', expires_in: 3600 }));
        } else if (grant === 'refresh_token' && params.get('refresh_token') === 'refresh-1') {
          res.end(JSON.stringify({ access_token: 'access-refreshed', expires_in: 3600 }));
        } else {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'The code is not valid.' }));
        }
        return;
      }
      if (req.method === 'GET' && url.startsWith('/v1.0/me')) {
        res.end(JSON.stringify({ displayName: 'Backup User', userPrincipalName: 'backup@example.com' }));
        return;
      }
      if (req.method === 'PUT' && url.includes('/v1.0/me/drive/root:/')) {
        lastUpload = { url, method: req.method, auth: req.headers.authorization ?? '', body };
        const decoded = decodeURIComponent(url.split('/me/drive/root:/')[1].split(':/content')[0]);
        const name = path.posix.basename(decoded);
        res.end(JSON.stringify({ name, size: Buffer.byteLength(body), webUrl: `https://onedrive.example/${name}` }));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: { message: 'not found' } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  mockBase = `http://127.0.0.1:${address.port}`;
  process.env.ONEDRIVE_CLIENT_ID = 'cid';
  process.env.ONEDRIVE_CLIENT_SECRET = 'sec';
  process.env.ONEDRIVE_TENANT_ID = 'tenant';
  process.env.ONEDRIVE_AUTH_BASE = mockBase;
  process.env.ONEDRIVE_GRAPH_BASE = `${mockBase}/v1.0`;
  process.env.ONEDRIVE_REDIRECT_URI = 'http://localhost:3000/api/onedrive/callback';
  process.env.ONEDRIVE_FOLDER = 'Zivbelle Backups';
  delete process.env.ONEDRIVE_REFRESH_TOKEN;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
  lastUpload = null;
  await disconnectOnedrive();
});

afterEach(async () => {
  while (createdBackups.length) {
    const name = createdBackups.pop()!;
    await unlink(path.join(backupDir(), name)).catch(() => undefined);
  }
});

describe('important contacts', () => {
  it('creates, searches, updates and deletes a contact', async () => {
    const created = await createContact({
      name: 'Ramesh Courier Desk', category: 'COURIER', role: 'Pickup contact', company: 'Delhivery',
      phone: '+91 98765 43210', altPhone: '', email: '', notes: 'Evening pickup at 5 pm',
    }, fx.admin);
    expect(created.category).toBe('COURIER');
    expect(await listContacts('ramesh')).toHaveLength(1);
    expect(await listContacts('bank')).toHaveLength(0);

    const updated = await updateContact(created.id, { phone: '9826011122', category: 'OFFICE' }, fx.manager);
    expect(updated.phone).toBe('9826011122');
    expect(updated.category).toBe('OFFICE');

    await expect(deleteContact(created.id, fx.manager)).resolves.toEqual({ ok: true });
    expect(await prisma.importantContact.count()).toBe(0);
  });

  it('blocks staff from changing contacts and rejects a bad phone number', async () => {
    await expectApiError(
      () => createContact({ name: 'Staff Contact', phone: '9876543210' }, fx.staff),
      'FORBIDDEN', 403,
    );
    await expect(createContact({ name: 'Bad Phone', phone: 'call me' }, fx.admin)).rejects.toThrow();
    expect(await prisma.importantContact.count()).toBe(0);
  });

  it('includes important contacts in a backup file', async () => {
    await createContact({ name: 'Office Landline', category: 'OFFICE', phone: '0731 4000000' }, fx.admin);
    const info = await createBackup();
    createdBackups.push(info.fileName);
    const raw = await readBackupFile(info.fileName);
    const payload = JSON.parse(raw) as { tables: Record<string, unknown[]> };
    expect(payload.tables.importantContact).toHaveLength(1);
  });
});

describe('onedrive backup upload', () => {
  it('shows a configured but not connected status and builds the sign-in URL', async () => {
    const status = await getOnedriveStatus();
    expect(status.configured).toBe(true);
    expect(status.connected).toBe(false);
    expect(status.missing).toEqual([]);
    const url = new URL(onedriveAuthorizeUrl('state-123'));
    expect(url.origin + url.pathname).toBe(`${mockBase}/tenant/oauth2/v2.0/authorize`);
    expect(url.searchParams.get('client_id')).toBe('cid');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/onedrive/callback');
    expect(url.searchParams.get('scope')).toContain('offline_access');
    expect(url.searchParams.get('scope')).toContain('Files.ReadWrite');
    expect(url.searchParams.get('state')).toBe('state-123');
  });

  it('reports missing setup when client credentials are not set', async () => {
    const id = process.env.ONEDRIVE_CLIENT_ID;
    const secret = process.env.ONEDRIVE_CLIENT_SECRET;
    delete process.env.ONEDRIVE_CLIENT_ID;
    delete process.env.ONEDRIVE_CLIENT_SECRET;
    try {
      const status = await getOnedriveStatus();
      expect(status.configured).toBe(false);
      expect(status.missing).toEqual(['ONEDRIVE_CLIENT_ID', 'ONEDRIVE_CLIENT_SECRET']);
      await expectApiError(() => uploadBackupToOneDrive('backup-2026-01-01T00-00-00-000Z.json'), 'ONEDRIVE_NOT_CONFIGURED', 422);
    } finally {
      process.env.ONEDRIVE_CLIENT_ID = id;
      process.env.ONEDRIVE_CLIENT_SECRET = secret;
    }
  });

  it('connects an account, uploads a backup to the OneDrive folder and disconnects', async () => {
    const connected = await completeOnedriveConnect('good-code', fx.admin.id);
    expect(connected.accountEmail).toBe('backup@example.com');
    expect(connected.folder).toBe('Zivbelle Backups');
    expect((await getOnedriveStatus()).connected).toBe(true);

    const backup = await createBackup();
    createdBackups.push(backup.fileName);
    const upload = await uploadBackupToOneDrive(backup.fileName);
    expect(upload.fileName).toBe(backup.fileName);
    expect(upload.webUrl).toContain(backup.fileName);
    expect(lastUpload?.method).toBe('PUT');
    expect(lastUpload?.auth).toBe('Bearer access-code');
    expect(lastUpload?.url).toContain('/v1.0/me/drive/root:/Zivbelle%20Backups/');
    const sent = JSON.parse(lastUpload?.body ?? '{}') as { tables?: Record<string, unknown[]> };
    expect(sent.tables).toBeTruthy();

    await disconnectOnedrive();
    const status = await getOnedriveStatus();
    expect(status.connected).toBe(false);
    await expectApiError(() => uploadBackupToOneDrive(backup.fileName), 'ONEDRIVE_NOT_CONNECTED', 422);
  });

  it('rejects a bad approval code and an invalid backup file name', async () => {
    await expectApiError(() => completeOnedriveConnect('bad-code', fx.admin.id), 'ONEDRIVE_AUTH_FAILED', 502);
    await expectApiError(() => uploadBackupToOneDrive('../secret.json'), 'INVALID_BACKUP_NAME', 422);
  });
});
