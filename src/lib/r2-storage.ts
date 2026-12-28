import crypto from 'crypto';

/**
 * Cloudflare R2 storage for uploaded files (product images, expense receipts,
 * courier PDFs). On Cloudflare Workers we use the native R2 binding (no API
 * token needed). Elsewhere (local dev, Vercel) we fall back to the
 * S3-compatible API using R2_* environment variables.
 */

type R2BucketLike = {
  put: (key: string, value: Uint8Array | ArrayBuffer | string, options?: { httpMetadata?: { contentType?: string } }) => Promise<unknown>;
  get: (key: string) => Promise<{ arrayBuffer: () => Promise<ArrayBuffer>; httpMetadata?: { contentType?: string } } | null>;
  delete: (key: string) => Promise<void>;
  list?: (options: { prefix?: string; cursor?: string }) => Promise<{ objects: { key: string }[]; truncated?: boolean; cursor?: string }>;
};

async function getBinding(): Promise<R2BucketLike | null> {
  try {
    const mod = await import('@opennextjs/cloudflare');
    const ctx = (mod as any).getCloudflareContext?.({ async: false });
    const binding = ctx?.env?.FILES;
    if (binding && typeof (binding as R2BucketLike).put === 'function') return binding as R2BucketLike;
    return null;
  } catch {
    return null;
  }
}

function cfg() {
  return {
    accountId: (process.env.R2_ACCOUNT_ID || '').trim(),
    bucket: (process.env.R2_BUCKET || '').trim(),
    accessKey: (process.env.R2_ACCESS_KEY_ID || '').trim(),
    secretKey: (process.env.R2_SECRET_ACCESS_KEY || '').trim(),
    prefix: (process.env.R2_PREFIX || 'files').replace(/^\/+|\/+$/g, ''),
  };
}

export function r2Configured(): boolean {
  const c = cfg();
  return Boolean(c.accountId && c.bucket && c.accessKey && c.secretKey);
}

export async function r2Available(): Promise<boolean> {
  if (await getBinding()) return true;
  return r2Configured();
}

function endpoint(): string {
  return `https://${cfg().accountId}.r2.cloudflarestorage.com`;
}

function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function hmac(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function signRequest(method: string, url: URL, headers: Record<string, string>, body: Buffer | string, accessKey: string, secretKey: string) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(typeof body === 'string' ? Buffer.from(body) : body);
  headers['x-amz-date'] = amzDate;
  headers['x-amz-content-sha256'] = payloadHash;
  const sortedHeaderKeys = Object.keys(headers).map((k) => k.toLowerCase()).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${headers[Object.keys(headers).find((h) => h.toLowerCase() === k)!].trim()}\\n`)
    .join('');
  const signedHeaders = sortedHeaderKeys.join(';');
  const canonicalRequest = [method, url.pathname, url.search.replace(/^\\?/, ''), canonicalHeaders, signedHeaders, payloadHash].join('\\n');
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\\n');
  const kDate = hmac(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmac(kDate, 'auto');
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  headers['Authorization'] = `AWS4-HMAC-SHA256 Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

export function r2KeyFor(fileName: string, folder = ''): string {
  const c = cfg();
  const prefix = c.prefix || 'files';
  const safe = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const cleanFolder = folder.replace(/^\/+|\/+$/g, '');
  const base = cleanFolder ? `${prefix}/${cleanFolder}` : prefix;
  return `${base}/${crypto.randomUUID()}-${safe}`;
}

const BACKUP_FILE_NAME = /^backup-[0-9TZ-]+\.json$/;

function backupKeyPrefix(): string {
  const c = cfg();
  return `${c.prefix || 'files'}/backups/`;
}

/** R2 key for one backup JSON file. */
export function backupR2Key(fileName: string): string {
  return `${backupKeyPrefix()}${fileName}`;
}

/** List backup file names stored in R2. Returns an empty list when R2 is not configured or listing fails. */
export async function listBackupsInR2(): Promise<string[]> {
  const names = new Set<string>();
  const prefix = backupKeyPrefix();
  const binding = await getBinding();
  if (binding) {
    if (typeof binding.list !== 'function') return [];
    try {
      let cursor: string | undefined;
      for (let page = 0; page < 100; page += 1) {
        const result = await binding.list({ prefix, cursor });
        for (const obj of result.objects ?? []) {
          const name = obj.key.slice(obj.key.lastIndexOf('/') + 1);
          if (BACKUP_FILE_NAME.test(name)) names.add(name);
        }
        if (!result.truncated || !result.cursor) break;
        cursor = result.cursor;
      }
    } catch {
      // Listing is optional; never break other backup sources.
    }
    return [...names];
  }
  const c = cfg();
  if (!r2Configured()) return [];
  const url = new URL(`${endpoint()}/${c.bucket}`);
  url.searchParams.set('list-type', '2');
  url.searchParams.set('prefix', prefix);
  url.searchParams.set('max-keys', '1000');
  const headers: Record<string, string> = {};
  signRequest('GET', url, headers, '', c.accessKey, c.secretKey);
  let res: Response;
  try {
    res = await fetch(url.toString(), { method: 'GET', headers, signal: AbortSignal.timeout(30000) });
  } catch {
    return [];
  }
  if (!res.ok) return [];
  const xml = await res.text();
  const regex = /<Key>([^<]+)<\/Key>/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    const key = decodeURIComponent(match[1]);
    const name = key.slice(key.lastIndexOf('/') + 1);
    if (BACKUP_FILE_NAME.test(name)) names.add(name);
  }
  return [...names];
}

export async function uploadToR2(key: string, body: Uint8Array, mimeType: string): Promise<void> {
  const binding = await getBinding();
  if (binding) {
    await binding.put(key, body, { httpMetadata: { contentType: mimeType || 'application/octet-stream' } });
    return;
  }
  const c = cfg();
  const url = new URL(`${endpoint()}/${c.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`);
  const buf = Buffer.from(body);
  const headers: Record<string, string> = {
    'Content-Type': mimeType || 'application/octet-stream',
    'Content-Length': String(buf.length),
  };
  signRequest('PUT', url, headers, buf, c.accessKey, c.secretKey);
  const res = await fetch(url.toString(), { method: 'PUT', headers, body: buf, signal: AbortSignal.timeout(120000) });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`R2 upload failed: ${detail.slice(0, 200) || `HTTP ${res.status}`}`);
  }
}

export async function downloadFromR2(key: string): Promise<Buffer | null> {
  const binding = await getBinding();
  if (binding) {
    const obj = await binding.get(key);
    if (!obj) return null;
    return Buffer.from(await obj.arrayBuffer());
  }
  const c = cfg();
  const url = new URL(`${endpoint()}/${c.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`);
  const headers: Record<string, string> = {};
  signRequest('GET', url, headers, '', c.accessKey, c.secretKey);
  let res: Response;
  try {
    res = await fetch(url.toString(), { method: 'GET', headers, signal: AbortSignal.timeout(120000) });
  } catch {
    return null;
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`R2 download failed: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

export async function deleteFromR2(key: string): Promise<void> {
  const binding = await getBinding();
  if (binding) {
    await binding.delete(key);
    return;
  }
  const c = cfg();
  const url = new URL(`${endpoint()}/${c.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`);
  const headers: Record<string, string> = {};
  signRequest('DELETE', url, headers, '', c.accessKey, c.secretKey);
  try {
    await fetch(url.toString(), { method: 'DELETE', headers, signal: AbortSignal.timeout(30000) });
  } catch {
    // Best effort.
  }
}
