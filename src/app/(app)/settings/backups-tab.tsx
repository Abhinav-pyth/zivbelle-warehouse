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
import type { BackupNotice, LastUpload, OnedriveStatus } from './settings-types';

export function BackupsTab({ backups, backupLocations, onedrive, notice, lastUpload: initialLastUpload, defaultAutoUpload }: { backups: string[]; backupLocations?: Record<string, { local: boolean; s3: boolean; oneDrive: boolean }>; onedrive: OnedriveStatus; notice: BackupNotice | null; lastUpload: LastUpload | null; defaultAutoUpload: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const [uploadName, setUploadName] = React.useState<string | null>(null);
  const [disconnecting, setDisconnecting] = React.useState(false);
  const [error, setError] = React.useState('');
  const [restoreText, setRestoreText] = React.useState<string | null>(null);
  const [restoreName, setRestoreName] = React.useState('');
  const [uploadToOneDrive, setUploadToOneDrive] = React.useState(defaultAutoUpload);
  const [lastUpload, setLastUpload] = React.useState<LastUpload | null>(initialLastUpload);

  async function create() {
    setBusy(true); setError('');
    try {
      const res = await apiFetch<{ fileName: string; rows: number; receiptFiles: number; remote?: { oneDrive?: { uploaded: boolean; webUrl?: string | null; error?: string }; s3?: { uploaded: boolean; url?: string; error?: string } } }>('/api/backups', {
        method: 'POST', json: { uploadToOneDrive: onedrive.connected && uploadToOneDrive },
      });
      const oneDrive = res.remote?.oneDrive;
      const s3 = res.remote?.s3;
      const uploaded = Boolean(oneDrive?.uploaded || s3?.uploaded);
      if (uploaded) {
        if (oneDrive?.uploaded && oneDrive.webUrl) setLastUpload({ fileName: res.fileName, webUrl: oneDrive.webUrl ?? null, at: new Date().toISOString() });
        toast(`Backup created${oneDrive?.uploaded ? ' and uploaded to OneDrive' : ''}${s3?.uploaded ? ' and uploaded to S3' : ''}: ${res.rows} rows and ${res.receiptFiles} bill file(s).`, 'success');
      } else if (oneDrive && !oneDrive.uploaded) {
        toast(`Backup saved on this computer, but OneDrive upload failed: ${oneDrive.error ?? 'unknown error'}`, 'error');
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
      const res = await apiFetch<{ oneDrive: { fileName: string; webUrl: string | null } }>(`/api/backups/${encodeURIComponent(name)}/upload`, { method: 'POST', json: {} });
      setLastUpload({ fileName: res.oneDrive.fileName, webUrl: res.oneDrive.webUrl, at: new Date().toISOString() });
      toast(`${name} uploaded to OneDrive.`, 'success');
      router.refresh();
    } catch (err) { toast(err instanceof Error ? err.message : 'Could not upload to OneDrive.', 'error'); } finally { setUploadName(null); }
  }

  async function disconnect() {
    setDisconnecting(true); setError('');
    try {
      const res = await apiFetch<{ message: string }>('/api/onedrive/disconnect', { method: 'POST', json: {} });
      toast(res.message, 'success');
      router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not disconnect OneDrive.'); } finally { setDisconnecting(false); }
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
      <Alert variant="info" title="Keep a copy outside this computer">A backup is one JSON file with all database rows and bill files. Download it, or connect OneDrive above to copy new backups to the cloud automatically. Restore replaces all current data, so create a fresh backup first.</Alert>
      {notice ? <Alert variant={notice.kind === 'success' ? 'success' : 'error'}>{notice.text}</Alert> : null}
      {error ? <Alert variant="error">{error}</Alert> : null}
      {!onedrive.connected ? <Alert variant="warning" title="Durable backup storage is not configured">Backups saved on this server can be lost. Connect OneDrive or another durable store before relying on backups.</Alert> : null}
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><Cloud className="h-5 w-5" /></div>
            <div>
              <CardTitle>OneDrive backup upload</CardTitle>
              <CardDescription>Copy backup files to OneDrive folder &quot;{onedrive.folder}&quot;, so a copy stays safe outside this computer.</CardDescription>
            </div>
          </div>
          {onedrive.connected ? <Badge variant="success">Connected</Badge> : onedrive.configured ? <Badge variant="muted">Not connected</Badge> : <Badge variant="warning">Setup needed</Badge>}
        </CardHeader>
        <CardContent className="space-y-4">
          {!onedrive.configured ? (
            <>
              <Alert variant="warning" title="Add Microsoft app details to .env to turn on OneDrive">
                Missing: <span className="font-mono text-xs font-semibold">{onedrive.missing.join(', ')}</span>. Then restart the server and connect your Microsoft account here.
              </Alert>
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-neutral-700">
                <li>In the Azure portal (portal.azure.com), open Microsoft Entra ID → App registrations → New registration.</li>
                <li>Add a Web redirect URI: <span className="break-all font-mono text-xs font-semibold">{onedrive.redirectUri}</span></li>
                <li>Open Certificates &amp; secrets → New client secret, then copy the secret value.</li>
                <li>Open API permissions → Microsoft Graph → Delegated permissions, and add Files.ReadWrite, User.Read and offline_access.</li>
                <li>Put ONEDRIVE_CLIENT_ID, ONEDRIVE_CLIENT_SECRET and ONEDRIVE_TENANT_ID (use &quot;common&quot; for work and personal accounts) in the server .env. ONEDRIVE_REDIRECT_URI must equal the redirect URI above. Restart the server.</li>
              </ol>
              <Button disabled><CloudUpload /> Connect OneDrive</Button>
            </>
          ) : !onedrive.connected ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-neutral-600">
                <p>Sign in with the Microsoft account that owns the OneDrive folder. The app asks for file access only.</p>
                <p className="mt-1 text-xs text-neutral-500">Redirect URI used by this server: <span className="break-all font-mono">{onedrive.redirectUri}</span></p>
              </div>
              <a href="/api/onedrive/connect" className={buttonVariants({ size: 'sm' })}><CloudUpload /> Connect OneDrive</a>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <p className="font-semibold text-ink">{onedrive.accountName || 'Microsoft account'}{onedrive.accountEmail ? <span className="font-normal text-neutral-500"> · {onedrive.accountEmail}</span> : null}</p>
                  <p className="mt-0.5 text-xs text-neutral-500">Folder: <span className="font-semibold text-neutral-700">{onedrive.folder}</span>{onedrive.connectedAt ? ` · Connected ${formatDate(onedrive.connectedAt, true)}` : ''}</p>
                  {onedrive.viaEnvToken ? <p className="mt-1 text-xs text-amber-700">Connected with ONEDRIVE_REFRESH_TOKEN from .env.</p> : null}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <a href="/api/onedrive/connect" className={buttonVariants({ variant: 'secondary', size: 'sm' })}><CloudUpload /> Reconnect</a>
                  <Button size="sm" variant="secondary" loading={disconnecting} onClick={disconnect}><Unplug /> Disconnect</Button>
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-neutral-700">
                <Checkbox checked={uploadToOneDrive} onChange={(e) => setUploadToOneDrive(e.target.checked)} /> Upload to OneDrive after creating each backup
              </label>
              {lastUpload ? (
                <p className="text-xs text-neutral-600">Last upload: <span className="font-mono">{lastUpload.fileName}</span> · {formatDate(lastUpload.at, true)}{' '}
                  {lastUpload.webUrl ? <a href={lastUpload.webUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-ink underline underline-offset-2">Open in OneDrive <ExternalLink className="h-3 w-3" /></a> : null}
                </p>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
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
                    const durable = loc.s3 || loc.oneDrive;
                    return <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${durable ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{durable ? 'Durable' : 'Local only'}</span>;
                  })()}
                  <div className="flex flex-wrap items-center gap-2">
                    {onedrive.connected ? <Button size="sm" variant="ghost" loading={uploadName === name} disabled={Boolean(uploadName)} onClick={() => uploadExisting(name)}><CloudUpload /> Upload to OneDrive</Button> : null}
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
