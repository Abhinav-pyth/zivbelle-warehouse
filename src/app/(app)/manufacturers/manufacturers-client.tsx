'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Factory, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Textarea } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';

interface ManufacturerRow { id: string; name: string; contactPerson: string | null; phone: string | null; email: string | null; address: string | null; notes: string | null; bankAccountHolder: string | null; bankName: string | null; bankAccountNumber: string | null; bankIfsc: string | null; bankBranch: string | null; upiId: string | null; isActive: boolean; createdAt: string; _count: { products: number } }

export function ManufacturersClient({ initial, canWrite }: { initial: { items: ManufacturerRow[]; search: string }; canWrite: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [search, setSearch] = React.useState(initial.search);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<ManufacturerRow | null>(null);
  const [archiving, setArchiving] = React.useState<ManufacturerRow | null>(null);
  const [busy, setBusy] = React.useState(false);

  function go(term = search) { router.push(term.trim() ? `/manufacturers?search=${encodeURIComponent(term.trim())}` : '/manufacturers'); }

  async function archive() {
    if (!archiving) return;
    setBusy(true);
    try { await apiFetch(`/api/manufacturers/${archiving.id}`, { method: 'DELETE' }); toast(`${archiving.name} archived.`, 'success'); setArchiving(null); router.refresh(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not archive manufacturer.', 'error'); } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader title="Manufacturers" description="Makers of the footwear designs, with their contact information. Products link to one manufacturer." actions={canWrite ? <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> New manufacturer</Button> : null} />
      <Card className="mb-4">
        <CardContent className="px-4 py-3.5">
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); go(); }}>
            <div className="relative min-w-[220px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search manufacturer name, contact or phone" className="pl-9" aria-label="Search manufacturers" /></div>
            <Button type="submit" variant="secondary">Search</Button>
            {search ? <Button type="button" variant="ghost" onClick={() => { setSearch(''); go(''); }}>Clear</Button> : null}
          </form>
        </CardContent>
      </Card>

      <div className="table-wrap">
        {initial.items.length === 0 ? <EmptyState icon={Factory} title="No manufacturers found" description={initial.search ? 'Try another search.' : 'Add the manufacturers who make your footwear.'} action={canWrite && !initial.search ? <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> New manufacturer</Button> : undefined} /> : (
          <table className="data-table">
            <thead><tr><th>Manufacturer</th><th>Contact person</th><th>Phone / Email</th><th>Address</th><th>Bank account</th><th>Notes</th><th className="text-right">Products</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
            <tbody>
              {initial.items.map((m) => (
                <tr key={m.id}>
                  <td><p className="font-semibold text-ink">{m.name}</p></td>
                  <td>{m.contactPerson ?? <span className="text-neutral-400">—</span>}</td>
                  <td className="text-xs">{m.phone ?? '—'}<br /><span className="text-neutral-500">{m.email ?? ''}</span></td>
                  <td className="max-w-[240px] text-xs text-neutral-600">{m.address ?? '—'}</td>
                  <td className="text-xs">{m.bankAccountNumber ? <>{m.bankName ?? 'Bank'}<br /><span className="text-neutral-500">{m.bankAccountNumber}{m.bankIfsc ? ` · ${m.bankIfsc}` : ''}{m.upiId ? ` · UPI: ${m.upiId}` : ''}</span></> : <span className="text-neutral-400">—</span>}</td>
                  <td className="max-w-[200px] text-xs text-neutral-600">{m.notes ?? '—'}</td>
                  <td className="text-right tabular-nums">{m._count.products}</td>
                  <td><Badge variant={m.isActive ? 'success' : 'muted'}>{m.isActive ? 'Active' : 'Inactive'}</Badge></td>
                  <td><div className="flex justify-end gap-1">{canWrite ? <Button size="sm" variant="ghost" onClick={() => { setEditing(m); setFormOpen(true); }}><Pencil /> Edit</Button> : null}{canWrite ? <Button size="icon" variant="ghost" onClick={() => setArchiving(m)} aria-label={`Archive ${m.name}`}><Trash2 className="text-red-600" /></Button> : null}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {formOpen ? <ManufacturerFormDialog key={editing?.id ?? 'new'} manufacturer={editing} onClose={() => setFormOpen(false)} onSaved={(msg) => { toast(msg, 'success'); setFormOpen(false); router.refresh(); }} /> : null}
      <Dialog open={Boolean(archiving)} onClose={() => setArchiving(null)} title="Archive manufacturer?" description="Products of this manufacturer keep their stock and history, but the link is removed." size="sm"
        footer={<><Button variant="secondary" onClick={() => setArchiving(null)}>Cancel</Button><Button variant="destructive" loading={busy} onClick={archive}><Trash2 /> Archive manufacturer</Button></>}>
        <p className="text-sm text-neutral-700">Archive <span className="font-semibold">{archiving?.name}</span>? This does not change any stock records.</p>
      </Dialog>
    </div>
  );
}

function ManufacturerFormDialog({ manufacturer, onClose, onSaved }: { manufacturer: ManufacturerRow | null; onClose: () => void; onSaved: (message: string) => void }) {
  const isEdit = Boolean(manufacturer);
  const [form, setForm] = React.useState({ name: manufacturer?.name ?? '', contactPerson: manufacturer?.contactPerson ?? '', phone: manufacturer?.phone ?? '', email: manufacturer?.email ?? '', address: manufacturer?.address ?? '', notes: manufacturer?.notes ?? '', bankAccountHolder: manufacturer?.bankAccountHolder ?? '', bankName: manufacturer?.bankName ?? '', bankAccountNumber: manufacturer?.bankAccountNumber ?? '', bankIfsc: manufacturer?.bankIfsc ?? '', bankBranch: manufacturer?.bankBranch ?? '', upiId: manufacturer?.upiId ?? '', isActive: manufacturer?.isActive ?? true });
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof typeof form, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const payload = { name: form.name, contactPerson: form.contactPerson || null, phone: form.phone || null, email: form.email || null, address: form.address || null, notes: form.notes || null, bankAccountHolder: form.bankAccountHolder || null, bankName: form.bankName || null, bankAccountNumber: form.bankAccountNumber || null, bankIfsc: form.bankIfsc || null, bankBranch: form.bankBranch || null, upiId: form.upiId || null, isActive: form.isActive };
      if (isEdit) { await apiFetch(`/api/manufacturers/${manufacturer!.id}`, { method: 'PUT', json: payload }); onSaved('Manufacturer updated.'); }
      else { await apiFetch('/api/manufacturers', { method: 'POST', json: payload }); onSaved('Manufacturer created.'); }
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save manufacturer.'); } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title={isEdit ? 'Edit manufacturer' : 'New manufacturer'} size="lg">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Manufacturer name" htmlFor="mfg-name" className="sm:col-span-2"><Input id="mfg-name" required value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="Contact person" htmlFor="mfg-contact"><Input id="mfg-contact" value={form.contactPerson} onChange={(e) => set('contactPerson', e.target.value)} /></Field>
          <Field label="Phone" htmlFor="mfg-phone"><Input id="mfg-phone" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
          <Field label="Email" htmlFor="mfg-email"><Input id="mfg-email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} /></Field>
          <Field label="Address" htmlFor="mfg-address"><Input id="mfg-address" value={form.address} onChange={(e) => set('address', e.target.value)} /></Field>
          <Field label="Account holder" htmlFor="mfg-bank-holder"><Input id="mfg-bank-holder" value={form.bankAccountHolder} onChange={(e) => set('bankAccountHolder', e.target.value)} /></Field>
          <Field label="Bank name" htmlFor="mfg-bank-name"><Input id="mfg-bank-name" value={form.bankName} onChange={(e) => set('bankName', e.target.value)} /></Field>
          <Field label="Account number" htmlFor="mfg-bank-number"><Input id="mfg-bank-number" value={form.bankAccountNumber} onChange={(e) => set('bankAccountNumber', e.target.value)} /></Field>
          <Field label="IFSC" htmlFor="mfg-bank-ifsc"><Input id="mfg-bank-ifsc" value={form.bankIfsc} onChange={(e) => set('bankIfsc', e.target.value)} /></Field>
          <Field label="Branch" htmlFor="mfg-bank-branch"><Input id="mfg-bank-branch" value={form.bankBranch} onChange={(e) => set('bankBranch', e.target.value)} /></Field>
          <Field label="UPI ID" htmlFor="mfg-upi"><Input id="mfg-upi" value={form.upiId} onChange={(e) => set('upiId', e.target.value)} /></Field>
          <Field label="Notes" htmlFor="mfg-notes" className="sm:col-span-2"><Textarea id="mfg-notes" rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        </div>
        {isEdit ? <label className="flex items-center gap-2 text-sm font-medium"><Checkbox checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} /> Manufacturer is active</label> : null}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>{isEdit ? 'Save changes' : 'Create manufacturer'}</Button></div>
      </form>
    </Dialog>
  );
}
