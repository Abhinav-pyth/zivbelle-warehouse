'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Archive, Cloud, CloudUpload, Download, ExternalLink, Unplug } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/form';
import { Alert, EmptyState } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { formatDate } from '@/lib/utils';
import type { BackupNotice, LastUpload, GoogleDriveStatus } from './settings-types';

export function BackupsTab({ backups, backupLocations, googleDrive, notice, lastUpload: initialLastUpload, defaultAutoUpload }: { backups: string[]; backupLocations?: Record<string, { local: boolean; r2?: boolean; s3: boolean; googleDrive: boolean }>; googleDrive: GoogleDriveStatus; notice: BackupNotice | null; lastUpload: LastUpload | null; defaultAutoUpload: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const [uploadName, setUploadName] = React.useState<string | null>(null);
  const [disconnecting, setDisconnecting] = React.useState(false);
  const [error, setError] = React.useState('');
  const [restoreText, setRestoreText] = React.useState<string | null>(null);
  const [restoreName, setRestoreName] = React.useState('');
  const [uploadToGoogleDrive, setUploadToGoogleDrive] = React.useState(defaultAutoUpload);
  const [lastUpload, setLastUpload] = React.useState<LastUpload | null>(initialLastUpload);
  const [googleDriveFiles, setGoogleDriveFiles] = React.useState<{ name: string; size: number | null; webUrl: string | null }[]>([]);
  React.useEffect(() => {
    if (!googleDrive.connected) return;
    let active = true;
    apiFetch<{ items: { name: string; size: number | null; webUrl: string | null }[] }>('/api/google-drive/files')
      .then((res) => { if (active) setGoogleDriveFiles(res.items ?? []); })
      .catch(() => { if (active) setGoogleDriveFiles([]); });
    return () => { active = false; };
  }, [googleDrive.connected]);

  async function create() {
    setBusy(true); setError('');
    try {
      const res = await apiFetch<{ fileName: string; rows: number; receiptFiles: number; remote?: { googleDrive?: { uploaded: boolean; webUrl?: string | null; error?: string }; s3?: { uploaded: boolean; url?: string; error?: string } } }>('/api/backups', {
        method: 'POST', json: { uploadToGoogleDrive: googleDrive.connected && uploadToGoogleDrive },
      });
      const googleDriveResult = res.remote?.googleDrive;
      const s3 = res.remote?.s3;
      const uploaded = Boolean(googleDriveResult?.uploaded || s3?.uploaded);
      if (uploaded) {
        if (googleDriveResult?.uploaded && googleDriveResult.webUrl) setLastUpload({ fileName: res.fileName, webUrl: googleDriveResult.webUrl ?? null, at: new Date().toISOString() });
        toast(`Backup created${googleDriveResult?.uploaded ? ' and uploaded to Google Drive' : ''}${s3?.uploaded ? ' and uploaded to S3' : ''}: ${res.rows} rows and ${res.receiptFiles} bill file(s).`, 'success');
      } else if (googleDriveResult && !googleDriveResult.uploaded) {
        toast(`Backup saved on this computer, but Google Drive upload failed: ${googleDriveResult.error ?? 'unknown error'}`, 'error');
      } else if (s3 && !s3.uploaded) {
        toast(`Backup saved on this computer, but S3 upload failed: ${s3.error ?? 'unknown error'}`, 'error');
      } else {
        toast(`Backup created: ${res.rows} rows and ${res.receiptFiles} bill file(s).`, 'success');
      }
      router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create backup.'); } finally { setBusy(false); }
  }

  async function uploadExisting(name: string) {
    setUploadName(name); setError('');
    try {
      const res = await apiFetch<{ googleDrive: { fileName: string; webUrl: string | null } }>(`/api/backups/${encodeURIComponent(name)}/upload`, { method: 'POST', json: {} });
      setLastUpload({ fileName: res.googleDrive.fileName, webUrl: res.googleDrive.webUrl, at: new Date().toISOString() });
      toast(`${name} uploaded to Google Drive.`, 'success');
      router.refresh();
    } catch (err) { toast(err instanceof Error ? err.message : 'Could not upload to Google Drive.', 'error'); } finally { setUploadName(null); }
  }

  async function disconnect() {
    setDisconnecting(true); setError('');
    try {
      const res = await apiFetch<{ message: string }>('/api/google-drive/disconnect', { method: 'POST', json: {} });
      toast(res.message, 'success');
      router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not disconnect Google Drive.'); } finally { setDisconnecting(false); }
  }

  async function pickRestore(file: File | undefined) {
    if (!file) return;
    setError('');
    try { setRestoreText(await file.text()); setRestoreName(file.name); }
    catch { setError('Could not read the backup file.'); }
  }

  async function restoreExisting(name: string) {
    setError('');
    try {
      const res = await fetch(`/api/backups/${encodeURIComponent(name)}`);
      if (!res.ok) throw new Error('Could not load the backup file.');
      setRestoreText(await res.text());
      setRestoreName(name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the backup file.');
    }
  }

  async function restore() {
    if (!restoreText) return;
    setBusy(true); setError('');
    try {
      const res = await apiFetch<{ rows: number; receiptFiles: number }>('/api/backups/restore', { method: 'POST', json: { content: restoreText } });
      toast(`Backup restored: ${res.rows} rows and ${res.receiptFiles} bill file(s). Sign in may be needed again if your user was not in the backup.`, 'success');
      setRestoreText(null); setRestoreName('');
      router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not restore backup.'); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <Alert variant="info" title="Keep a copy outside this computer">A backup is one JSON file with all database rows and bill files. Download it, or connect Google Drive above to copy new backups to the cloud automatically. Restore replaces all current data, so create a fresh backup first.</Alert>
      {notice ? <Alert variant={notice.kind === 'success' ? 'success' : 'error'}>{notice.text}</Alert> : null}
      {error ? <Alert variant="error">{error}</Alert> : null}
      {!googleDrive.connected ? <Alert variant="warning" title="Durable backup storage is not configured">Backups saved on this server can be lost. Connect Google Drive or another durable store before relying on backups.</Alert> : null}
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><Cloud className="h-5 w-5" /></div>
            <div>
              <CardTitle>Google Drive backup upload</CardTitle>
              <CardDescription>Copy backup files to Google Drive folder &quot;{googleDrive.folder}&quot;, so a copy stays safe outside this computer.</CardDescription>
            </div>
          </div>
          {googleDrive.connected ? <Badge variant="success">Connected</Badge> : googleDrive.configured ? <Badge variant="muted">Not connected</Badge> : <Badge variant="warning">Setup needed</Badge>}
        </CardHeader>
        <CardContent className="space-y-4">
          {!googleDrive.configured ? (
            <>
              <Alert variant="warning" title="Add Google app details to .env to turn on Google Drive">
                Missing: <span className="font-mono text-xs font-semibold">{googleDrive.missing.join(', ')}</span>. Then restart the server and connect your Google account here.
              </Alert>
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-neutral-700">
                <li>In Google Cloud Console (console.cloud.google.com), open APIs &amp; Services → Credentials → Create credentials → OAuth client ID (Web application).</li>
                <li>Add a Web redirect URI: <span className="break-all font-mono text-xs font-semibold">{googleDrive.redirectUri}</span></li>
                <li>Copy the client ID and client secret into the server .env.</li>
                <li>Enable the Google Drive API and request scopes drive.file, userinfo.email and userinfo.profile.</li>
                <li>Put GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the server .env. GOOGLE_REDIRECT_URI must equal the redirect URI above. Restart the server.</li>
              </ol>
              <Button disabled><CloudUpload /> Connect Google Drive</Button>
            </>
          ) : !googleDrive.connected ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-neutral-600">
                <p>Sign in with the Google account that owns the Google Drive folder. The app asks for file access only.</p>
                <p className="mt-1 text-xs text-neutral-500">Redirect URI used by this server: <span className="break-all font-mono">{googleDrive.redirectUri}</span></p>
              </div>
              <a href="/api/google-drive/connect" className={buttonVariants({ size: 'sm' })}><CloudUpload /> Connect Google Drive</a>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <p className="font-semibold text-ink">{googleDrive.accountName || 'Google account'}{googleDrive.accountEmail ? <span className="font-normal text-neutral-500"> · {googleDrive.accountEmail}</span> : null}</p>
                  <p className="mt-0.5 text-xs text-neutral-500">Folder: <span className="font-semibold text-neutral-700">{googleDrive.folder}</span>{googleDrive.connectedAt ? ` · Connected ${formatDate(googleDrive.connectedAt, true)}` : ''}</p>
                  {googleDrive.viaEnvToken ? <p className="mt-1 text-xs text-amber-700">Connected with GOOGLE_REFRESH_TOKEN from .env.</p> : null}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <a href="/api/google-drive/connect" className={buttonVariants({ variant: 'secondary', size: 'sm' })}><CloudUpload /> Reconnect</a>
                  <Button size="sm" variant="secondary" loading={disconnecting} onClick={disconnect}><Unplug /> Disconnect</Button>
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-neutral-700">
                <Checkbox checked={uploadToGoogleDrive} onChange={(e) => setUploadToGoogleDrive(e.target.checked)} /> Upload to Google Drive after creating each backup
              </label>
              {lastUpload ? (
                <p className="text-xs text-neutral-600">Last upload: <span className="font-mono">{lastUpload.fileName}</span> · {formatDate(lastUpload.at, true)}{' '}
                  {lastUpload.webUrl ? <a href={lastUpload.webUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-ink underline underline-offset-2">Open in Google Drive <ExternalLink className="h-3 w-3" /></a> : null}
                </p>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
      {googleDrive.connected ? (
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-3">
            <div><CardTitle>Google Drive files ({googleDriveFiles.length})</CardTitle><CardDescription>Files in the Google Drive folder &quot;{googleDrive.folder}&quot;.</CardDescription></div>
          </CardHeader>
          <CardContent>
            {googleDriveFiles.length === 0 ? <EmptyState icon={Cloud} title="No Google Drive files" description="Upload a backup to see it here." /> : (
              <ul className="divide-y divide-neutral-100 rounded-xl border border-neutral-200">
                {googleDriveFiles.map((f) => (
                  <li key={f.name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                    <span className="font-mono text-xs">{f.name}</span>
                    {f.size !== null ? <span className="text-xs text-neutral-500">{Math.round(f.size / 1024)} KB</span> : null}
                    {f.webUrl ? <a href={f.webUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink underline underline-offset-2"><ExternalLink className="h-3.5 w-3.5" /> Open</a> : null}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div><CardTitle>Backups ({backups.length})</CardTitle><CardDescription>Saved on this computer in storage/backups. Download a copy or restore a saved backup. A daily backup can also be run with the command: npm run db:backup</CardDescription></div>
          <Button loading={busy && !restoreText} onClick={create}><Archive /> Create backup now</Button>
        </CardHeader>
        <CardContent>
          {backups.length === 0 ? <EmptyState icon={Archive} title="No backups yet" description="Create the first backup now." /> : (
            <ul className="divide-y divide-neutral-100 rounded-xl border border-neutral-200">
              {backups.map((name) => (
                <li key={name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                  <span className="font-mono text-xs">{name}</span>
                  {(() => {
                    const loc = backupLocations?.[name];
                    if (!loc) return null;
                    const durable = loc.r2 || loc.s3 || loc.googleDrive;
                    return <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${durable ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{durable ? 'Durable' : 'Local only'}</span>;
                  })()}
                  <div className="flex flex-wrap items-center gap-2">
                    {googleDrive.connected ? <Button size="sm" variant="ghost" loading={uploadName === name} disabled={Boolean(uploadName)} onClick={() => uploadExisting(name)}><CloudUpload /> Upload to Google Drive</Button> : null}
                    <Button size="sm" variant="ghost" onClick={() => void restoreExisting(name)} title="Load this backup and ask for confirmation before restoring">Restore</Button>
                    <a href={`/api/backups/${name}`} className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink underline underline-offset-2"><Download className="h-3.5 w-3.5" /> Download</a>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Restore from a file on this computer</CardTitle><CardDescription>Choose a backup JSON file you downloaded earlier. You will be asked to confirm before any data changes.</CardDescription></CardHeader>
        <CardContent>
          <input type="file" accept=".json,application/json" onChange={(e) => { void pickRestore(e.target.files?.[0]); e.target.value = ''; }} className="block w-full rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-3 py-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-ink file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white" />
        </CardContent>
      </Card>
      {restoreText ? (
        <Dialog open onClose={() => { if (!busy) { setRestoreText(null); setRestoreName(''); } }} title="Restore this backup?" size="sm" footer={<><Button variant="secondary" disabled={busy} onClick={() => { setRestoreText(null); setRestoreName(''); }}>Cancel</Button><Button variant="destructive" loading={busy} onClick={restore}>Restore and replace all data</Button></>}>
          <p className="text-sm text-neutral-700">File: <span className="font-mono text-xs">{restoreName}</span></p>
          <p className="mt-2 text-sm text-red-700">All current products, orders, stock, accounts and bill files will be replaced by this backup. This cannot be undone unless you have a newer backup.</p>
        </Dialog>
      ) : null}
    </div>
  );
}
