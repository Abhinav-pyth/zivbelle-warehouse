import crypto from 'crypto';
import { ApiError } from './http';
import { readBackupFile, BACKUP_NAME } from './backup';

function cfg() {
  return {
    endpoint: (process.env.S3_ENDPOINT || '').replace(/\/+$/, ''),
    bucket: process.env.S3_BUCKET?.trim() || '',
    region: process.env.S3_REGION?.trim() || 'us-east-1',
    accessKey: process.env.S3_ACCESS_KEY?.trim() || '',
    secretKey: process.env.S3_SECRET_KEY?.trim() || '',
    prefix: (process.env.S3_PREFIX?.trim() || 'zivbelle-backups').replace(/^\/+|\/+$/g, ''),
  };
}

export function s3Configured(): boolean {
  const c = cfg();
  return Boolean(c.endpoint && c.bucket && c.accessKey && c.secretKey);
}

function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function hmac(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function signRequest(method: string, url: URL, headers: Record<string, string>, body: Buffer | string, region: string, accessKey: string, secretKey: string) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(typeof body === 'string' ? Buffer.from(body) : body);
  headers['x-amz-date'] = amzDate;
  headers['x-amz-content-sha256'] = payloadHash;
  const sortedHeaderKeys = Object.keys(headers).map((k) => k.toLowerCase()).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headers[Object.keys(headers).find((h) => h.toLowerCase() === k)!].trim()}\n`).join('');
  const signedHeaders = sortedHeaderKeys.join(';');
  const canonicalRequest = [method, url.pathname, url.search.replace(/^\?/, ''), canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmac(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  headers['Authorization'] = `AWS4-HMAC-SHA256 Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

export interface S3UploadResult {
  fileName: string;
  sizeBytes: number;
  url: string;
}

export async function uploadBackupToS3(fileName: string): Promise<S3UploadResult> {
  if (!BACKUP_NAME.test(fileName)) throw new ApiError(422, 'Backup file name is not valid.', 'INVALID_BACKUP_NAME');
  if (!s3Configured()) throw new ApiError(422, 'S3 storage is not configured. Set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY.', 'S3_NOT_CONFIGURED');
  const c = cfg();
  let content: string;
  try { content = await readBackupFile(fileName); } catch { throw new ApiError(404, 'Backup file not found.', 'BACKUP_NOT_FOUND'); }
  const body = Buffer.from(content, 'utf8');
  const key = `${c.prefix}/${fileName}`;
  const url = new URL(`${c.endpoint}/${c.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`);
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Content-Length': String(body.length) };
  signRequest('PUT', url, headers, body, c.region, c.accessKey, c.secretKey);
  let res: Response;
  try {
    res = await fetch(url.toString(), { method: 'PUT', headers, body, signal: AbortSignal.timeout(120000) });
  } catch {
    throw new ApiError(502, 'Could not reach S3 storage.', 'S3_UNAVAILABLE');
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new ApiError(502, `S3 upload failed: ${String(detail).slice(0, 200) || `HTTP ${res.status}`}`, 'S3_UPLOAD_FAILED');
  }
  // Verify by HEAD.
  const headHeaders: Record<string, string> = {};
  signRequest('HEAD', url, headHeaders, '', c.region, c.accessKey, c.secretKey);
  const head = await fetch(url.toString(), { method: 'HEAD', headers: headHeaders, signal: AbortSignal.timeout(30000) }).catch(() => null);
  const remoteSize = head && head.ok ? Number(head.headers.get('content-length') || body.length) : body.length;
  if (remoteSize !== body.length) {
    throw new ApiError(502, 'S3 upload verification failed: size mismatch.', 'S3_VERIFY_FAILED');
  }
  return { fileName, sizeBytes: body.length, url: url.toString() };
}

export async function downloadBackupFromS3(fileName: string): Promise<string> {
  if (!BACKUP_NAME.test(fileName)) throw new ApiError(422, 'Backup file name is not valid.', 'INVALID_BACKUP_NAME');
  if (!s3Configured()) throw new ApiError(422, 'S3 storage is not configured.', 'S3_NOT_CONFIGURED');
  const c = cfg();
  const key = `${c.prefix}/${fileName}`;
  const url = new URL(`${c.endpoint}/${c.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`);
  const headers: Record<string, string> = {};
  signRequest('GET', url, headers, '', c.region, c.accessKey, c.secretKey);
  let res: Response;
  try {
    res = await fetch(url.toString(), { method: 'GET', headers, signal: AbortSignal.timeout(120000) });
  } catch {
    throw new ApiError(502, 'Could not reach S3 storage.', 'S3_UNAVAILABLE');
  }
  if (!res.ok) throw new ApiError(502, `S3 download failed: HTTP ${res.status}`, 'S3_DOWNLOAD_FAILED');
  return await res.text();
}

export async function listBackupsS3(): Promise<string[]> {
  if (!s3Configured()) return [];
  const c = cfg();
  const prefix = `${c.prefix}/`;
  const url = new URL(`${c.endpoint}/${c.bucket}`);
  url.searchParams.set('list-type', '2');
  url.searchParams.set('prefix', prefix);
  url.searchParams.set('max-keys', '1000');
  const headers: Record<string, string> = {};
  signRequest('GET', url, headers, '', c.region, c.accessKey, c.secretKey);
  let res: Response;
  try {
    res = await fetch(url.toString(), { method: 'GET', headers, signal: AbortSignal.timeout(30000) });
  } catch {
    return [];
  }
  if (!res.ok) return [];
  const xml = await res.text();
  const keys: string[] = [];
  const regex = /<Key>([^<]+)<\/Key>/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    const key = decodeURIComponent(match[1]);
    const name = key.slice(key.lastIndexOf('/') + 1);
    if (BACKUP_NAME.test(name)) keys.push(name);
  }
  return [...new Set(keys)];
}
