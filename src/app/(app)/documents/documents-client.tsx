'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Copy, Download, File as FileIcon, FileImage, FileSpreadsheet, FileText, FolderOpen, Landmark, Pencil, Search, Share2, Trash2, Upload, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { FinanceNav } from '@/components/ui/finance-nav';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { cn, formatDate } from '@/lib/utils';
import { csvEscape } from '@/lib/tabular';
import { useSortable } from '@/lib/use-sortable';
import { useSortHeader, useFilterHeader } from '@/components/ui/table-sort';

const DOCUMENT_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt';

interface DocumentRow {
  id: string; title: string; category: string; description: string | null; fileName: string; mimeType: string;
  sizeBytes: number; createdAt: string; updatedAt: string; uploadedBy: { name: string } | null;
}

const CATEGORIES: { key: string; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'LEGAL', label: 'Legal', icon: FileText },
  { key: 'TAX', label: 'Tax & GST', icon: FileText },
  { key: 'GST', label: 'GST Invoices', icon: FileText },
  { key: 'BANK', label: 'Bank', icon: Landmark },
  { key: 'LICENSE', label: 'Licenses', icon: FileText },
  { key: 'HR', label: 'HR & Staff', icon: Users },
  { key: 'CONTRACT', label: 'Contracts', icon: FileText },
  { key: 'OTHER', label: 'Other', icon: FolderOpen },
];

function categoryLabel(key: string) {
  return CATEGORIES.find((c) => c.key === key)?.label ?? 'Other';
}

function fileIcon(mimeType: string) {
  if (mimeType.startsWith('image/')) return FileImage;
  if (mimeType.includes('spreadsheet') || mimeType.includes('excel') || mimeType === 'text/csv') return FileSpreadsheet;
  if (mimeType === 'application/pdf' || mimeType.startsWith('text/') || mimeType.includes('word')) return FileText;
  return FileIcon;
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentsClient({ initial, canWrite, maxMb, fixedCategory }: { initial: { items: DocumentRow[] }; canWrite: boolean; maxMb: number; fixedCategory?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [search, setSearch] = React.useState('');
  const [category, setCategory] = React.useState(fixedCategory ?? 'ALL');
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<DocumentRow | null>(null);
  const [deleting, setDeleting] = React.useState<DocumentRow | null>(null);
  const [busy, setBusy] = React.useState(false);
  const isGst = fixedCategory === 'GST';
  const [shareUrl, setShareUrl] = React.useState<string | null>(null);
  const [shareCreatedAt, setShareCreatedAt] = React.useState<string | null>(null);
  const [shareBusy, setShareBusy] = React.useState(false);
  const [shareLoaded, setShareLoaded] = React.useState(false);

  const term = search.trim().toLowerCase();
  const [colFilters, setColFilters] = React.useState<Record<string, string>>({});
  const { sortKey, sortDir, toggle, sorted } = useSortable(initial.items, 'title', 'asc');
  const counts = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const d of initial.items) map[d.category] = (map[d.category] ?? 0) + 1;
    return map;
  }, [initial.items]);
  const totalBytes = initial.items.reduce((s, d) => s + d.sizeBytes, 0);
  const docs = sorted.filter((d) => {
    if (category !== 'ALL' && d.category !== category) return false;
    if (!term) return true;
    return [d.title, d.description, d.fileName, d.category, d.uploadedBy?.name].some((v) => (v ?? '').toLowerCase().includes(term));
  }).filter((d) => {
    const get = (k: string) => (colFilters[k] ?? '').trim().toLowerCase();
    if (get('doc') && !`${d.title} ${d.description ?? ''}`.toLowerCase().includes(get('doc'))) return false;
    if (get('cat') && !d.category.toLowerCase().includes(get('cat'))) return false;
    if (get('file') && !`${d.fileName}`.toLowerCase().includes(get('file'))) return false;
    if (get('up') && !`${formatDate(d.createdAt, true)} ${d.uploadedBy?.name ?? ''}`.toLowerCase().includes(get('up'))) return false;
    return true;
  });

  React.useEffect(() => {
    if (!isGst || !canWrite) { setShareLoaded(true); return; }
    let active = true;
    apiFetch<{ active: boolean; url: string | null; createdAt: string | null }>('/api/gst-share')
      .then((r) => { if (!active) return; setShareUrl(r.url); setShareCreatedAt(r.createdAt); })
      .catch(() => {})
      .finally(() => { if (active) setShareLoaded(true); });
    return () => { active = false; };
  }, [isGst, canWrite]);

  async function createShare() {
    setShareBusy(true);
    try {
      const r = await apiFetch<{ active: boolean; url: string | null; createdAt: string | null }>('/api/gst-share', { method: 'POST' });
      setShareUrl(r.url); setShareCreatedAt(r.createdAt);
      toast('Share link created. Copy it and send it to your CA.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create share link.', 'error');
    } finally { setShareBusy(false); }
  }

  async function revokeShare() {
    setShareBusy(true);
    try {
      await apiFetch('/api/gst-share', { method: 'DELETE' });
      setShareUrl(null); setShareCreatedAt(null);
      toast('Share link revoked.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not revoke share link.', 'error');
    } finally { setShareBusy(false); }
  }

  function copyShare() {
    if (!shareUrl) return;
    if (!navigator.clipboard) { toast('Could not copy. Select and copy manually.', 'error'); return; }
    navigator.clipboard.writeText(shareUrl).then(() => toast('Link copied.', 'success')).catch(() => toast('Could not copy. Select and copy manually.', 'error'));
  }

  function exportCsv() {
    const header = ['Title', 'Category', 'File name', 'Size (bytes)', 'Uploaded', 'Uploaded by', 'Description'];
    const rows = docs.map((d) => [d.title, d.category, d.fileName, d.sizeBytes, formatDate(d.createdAt, true), d.uploadedBy?.name ?? 'System', d.description ?? '']);
    const csv = [header, ...rows].map((r) => r.map((v) => csvEscape(v)).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv + '\r\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = isGst ? 'gst-invoices.csv' : 'company-documents.csv';
    a.click(); URL.revokeObjectURL(url);
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await apiFetch(`/api/company-documents/${deleting.id}`, { method: 'DELETE' });
      toast(`${deleting.title} deleted.`, 'success');
      setDeleting(null);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete document.', 'error');
    } finally { setBusy(false); }
  }

  const SortTh = useSortHeader(sortKey, sortDir, toggle);
  const FilterTh = useFilterHeader(colFilters, setColFilters);

  return (
    <div>
      <PageHeader
        title={fixedCategory === 'GST' ? 'GST Invoices' : 'Company Documents'}
        description={fixedCategory === 'GST' ? 'Upload GST invoices and keep them in one place. Files are stored in the database and included in every backup, so you can share them with your CA later.' : 'Keep company papers in one place: registrations, GST and tax records, bank letters, licenses, contracts and staff files. Files are stored in the database and included in every backup.'}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" onClick={exportCsv}><Download /> Export CSV</Button>
            {canWrite ? <Button onClick={() => setUploadOpen(true)}><Upload /> {fixedCategory === 'GST' ? 'Upload invoice' : 'Upload document'}</Button> : null}
          </div>
        }
      />

      {isGst ? <FinanceNav /> : null}

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Documents</p><p className="mt-1 text-2xl font-bold text-ink">{initial.items.length}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Storage used</p><p className="mt-1 text-2xl font-bold text-ink">{formatSize(totalBytes)}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Max file size</p><p className="mt-1 text-2xl font-bold text-ink">{maxMb} MB</p></CardContent></Card>
      </div>

      {isGst && canWrite ? (
        <Card className="mb-5">
          <CardHeader>
            <CardTitle>Share with your CA</CardTitle>
            <CardDescription>Create a link your CA can open without signing in to view and download these invoices. Revoke it any time.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!shareLoaded ? (
              <p className="text-sm text-neutral-500">Loading…</p>
            ) : shareUrl ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Input readOnly value={shareUrl} className="min-w-[280px] flex-1 font-mono text-xs" aria-label="Share link" />
                  <Button type="button" variant="secondary" onClick={copyShare}><Copy /> Copy</Button>
                  <Button type="button" variant="secondary" className="text-red-700 hover:bg-red-50" onClick={revokeShare} loading={shareBusy}><Trash2 /> Revoke</Button>
                </div>
                {shareCreatedAt ? <p className="text-xs text-neutral-500">Created {formatDate(shareCreatedAt, true)}. Anyone with this link can view and download the GST invoices.</p> : null}
              </>
            ) : (
              <Button type="button" onClick={createShare} loading={shareBusy}><Share2 /> Create share link</Button>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card className="mb-5">
        <CardContent className="space-y-3 px-4 py-3.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, file name, description or uploader" className="pl-9" aria-label="Search company documents" />
          </div>
          {!fixedCategory ? (
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setCategory('ALL')} className={cn('rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors', category === 'ALL' ? 'border-ink bg-ink text-white' : 'border-neutral-200 bg-white text-neutral-600 hover:border-neutral-400')}>All ({initial.items.length})</button>
              {CATEGORIES.map((c) => (
                <button key={c.key} type="button" onClick={() => setCategory(c.key)} className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors', category === c.key ? 'border-ink bg-ink text-white' : 'border-neutral-200 bg-white text-neutral-600 hover:border-neutral-400')}>
                  <c.icon className="h-3.5 w-3.5" /> {c.label} ({counts[c.key] ?? 0})
                </button>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Saved documents</CardTitle>
          <CardDescription>Click a file name to open or download it. PDFs and images open in the browser. Other files download.</CardDescription>
        </CardHeader>
        <CardContent>
          {docs.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title={initial.items.length === 0 ? (isGst ? 'No GST invoices yet' : 'No company documents yet') : 'No documents match your search'}
              description={initial.items.length === 0 ? (isGst ? `Upload your first GST invoice. PDF, image, Word, Excel, CSV or text file up to ${maxMb} MB.` : `Upload your first company paper. PDF, image, Word, Excel, CSV or text file up to ${maxMb} MB.`) : 'Try another search or category.'}
              action={canWrite && initial.items.length === 0 ? <Button onClick={() => setUploadOpen(true)}><Upload /> {isGst ? 'Upload invoice' : 'Upload document'}</Button> : undefined}
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-neutral-200">
              <table className="data-table">
                <thead>
                  <tr><SortTh k="title" label="Document" /><SortTh k="category" label="Category" /><SortTh k="fileName" label="File" /><SortTh k="createdAt" label="Uploaded" /><th className="text-right">Actions</th></tr>
                  <tr><FilterTh k="doc" placeholder="Document" /><FilterTh k="cat" placeholder="Category" /><FilterTh k="file" placeholder="File" /><FilterTh k="up" placeholder="Uploaded" /><th></th></tr>
                </thead>
                <tbody>
                  {docs.map((d) => {
                    const Icon = fileIcon(d.mimeType);
                    return (
                      <tr key={d.id}>
                        <td>
                          <div className="flex items-start gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-ink"><Icon className="h-4 w-4" /></div>
                            <div className="min-w-0">
                              <p className="font-semibold text-ink">{d.title}</p>
                              {d.description ? <p className="mt-0.5 max-w-md text-xs leading-relaxed text-neutral-500">{d.description}</p> : null}
                            </div>
                          </div>
                        </td>
                        <td><Badge variant="muted">{categoryLabel(d.category)}</Badge></td>
                        <td className="text-xs">
                          <a href={`/api/company-documents/${d.id}/file`} target="_blank" rel="noreferrer" className="inline-flex max-w-[220px] items-center gap-1.5 truncate font-semibold text-ink underline underline-offset-2"><Download className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{d.fileName}</span></a>
                          <p className="mt-0.5 text-neutral-500">{formatSize(d.sizeBytes)}</p>
                        </td>
                        <td className="text-xs text-neutral-600">{formatDate(d.createdAt, true)}<p className="text-neutral-500">{d.uploadedBy?.name ?? 'System'}</p></td>
                        <td>
                          <div className="flex justify-end gap-1">
                            {canWrite ? <Button size="sm" variant="ghost" onClick={() => setEditing(d)}><Pencil /> Edit</Button> : null}
                            {canWrite ? <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50" onClick={() => setDeleting(d)}><Trash2 /> Delete</Button> : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {uploadOpen ? <UploadDialog maxMb={maxMb} defaultCategory={fixedCategory} onClose={() => setUploadOpen(false)} onSaved={(msg) => { toast(msg, 'success'); setUploadOpen(false); router.refresh(); }} /> : null}
      {editing ? <EditDialog key={editing.id} doc={editing} onClose={() => setEditing(null)} onSaved={(msg) => { toast(msg, 'success'); setEditing(null); router.refresh(); }} /> : null}
      <Dialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete document?"
        description="The file is removed from the database and from future backups."
        size="sm"
        footer={<><Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button><Button variant="destructive" loading={busy} onClick={remove}><Trash2 /> Delete document</Button></>}
      >
        <p className="text-sm text-neutral-700">Delete <span className="font-semibold">{deleting?.title}</span> ({deleting?.fileName})? This cannot be undone.</p>
      </Dialog>
    </div>
  );
}

function UploadDialog({ maxMb, defaultCategory, onClose, onSaved }: { maxMb: number; defaultCategory?: string; onClose: () => void; onSaved: (message: string) => void }) {
  const isGst = defaultCategory === 'GST';
  const [title, setTitle] = React.useState('');
  const [category, setCategory] = React.useState(defaultCategory ?? 'LEGAL');
  const [description, setDescription] = React.useState('');
  const [file, setFile] = React.useState<File | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  function pickFile(f: File | undefined) {
    setError('');
    setFile(f ?? null);
    if (f && !title.trim()) setTitle(f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').slice(0, 150));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (!file) { setError('Choose a file to upload.'); return; }
    if (file.size > maxMb * 1024 * 1024) { setError(`File must be ${maxMb} MB or smaller.`); return; }
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('title', title);
      form.append('category', category);
      form.append('description', description);
      await apiFetch('/api/company-documents', { method: 'POST', body: form });
      onSaved(isGst ? 'GST invoice uploaded.' : 'Document uploaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload document.');
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title={isGst ? 'Upload GST invoice' : 'Upload company document'} description={`PDF, image, Word, Excel, CSV or text file. Maximum ${maxMb} MB.`} size="md">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="rounded-xl border border-dashed border-neutral-300 bg-neutral-50/60 p-3.5">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-ink"><Upload className="h-4 w-4" /> Choose file</p>
          <p className="mt-0.5 text-xs text-neutral-500">Allowed: {DOCUMENT_ACCEPT.replace(/\./g, '').replace(/,/g, ', ').toUpperCase()}</p>
          <Input className="mt-2 max-w-full" type="file" accept={DOCUMENT_ACCEPT} aria-label="Document file" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
          {file ? <p className="mt-1 text-xs text-neutral-600">Selected: <span className="font-semibold">{file.name}</span> · {formatSize(file.size)}</p> : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" htmlFor="doc-title" className="sm:col-span-2"><Input id="doc-title" required minLength={2} maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. GST registration certificate" /></Field>
          {!defaultCategory ? <Field label="Category" htmlFor="doc-category"><Select id="doc-category" value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</Select></Field> : null}
          <Field label="Description (optional)" htmlFor="doc-desc" className="sm:col-span-2"><Textarea id="doc-desc" rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this file is, number, expiry date, etc." /></Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}><Upload /> {isGst ? 'Upload invoice' : 'Upload document'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function EditDialog({ doc, onClose, onSaved }: { doc: DocumentRow; onClose: () => void; onSaved: (message: string) => void }) {
  const [title, setTitle] = React.useState(doc.title);
  const [category, setCategory] = React.useState(doc.category);
  const [description, setDescription] = React.useState(doc.description ?? '');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      await apiFetch(`/api/company-documents/${doc.id}`, { method: 'PATCH', json: { title, category, description: description || null } });
      onSaved('Document updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update document.');
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title="Edit document details" description={doc.fileName} size="md">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label="Title" htmlFor="doc-edit-title"><Input id="doc-edit-title" required minLength={2} maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Category" htmlFor="doc-edit-category"><Select id="doc-edit-category" value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</Select></Field>
        <Field label="Description (optional)" htmlFor="doc-edit-desc"><Textarea id="doc-edit-desc" rows={3} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Save changes</Button>
        </div>
      </form>
    </Dialog>
  );
}
