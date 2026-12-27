'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Building2, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Textarea } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { FilterBar, SearchInput } from '@/components/ui/filters';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { useSortable } from '@/lib/use-sortable';
import { useSortHeader } from '@/components/ui/table-sort';

interface SupplierRow { id: string; name: string; contactPerson: string | null; phone: string | null; email: string | null; gstin: string | null; address: string | null; isActive: boolean; leadTimeDays: number; safetyStockDays: number; createdAt: string; _count: { purchases: number } }

export function SuppliersClient({ initial, canWrite }: { initial: { items: SupplierRow[]; search: string }; canWrite: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [search, setSearch] = React.useState(initial.search);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<SupplierRow | null>(null);
  const [items, setItems] = React.useState(initial.items);
  const [archiving, setArchiving] = React.useState<SupplierRow | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => { setItems(initial.items); }, [initial.items]);

  function go(term = search) { router.push(term.trim() ? `/suppliers?search=${encodeURIComponent(term.trim())}` : '/suppliers'); }

  async function archive() {
    if (!archiving) return;
    const target = archiving;
    setBusy(true);
    // Optimistic removal from the list.
    setItems((prev) => prev.filter((s) => s.id !== target.id));
    try {
      await apiFetch(`/api/suppliers/${target.id}`, { method: 'DELETE' });
      toast(`${target.name} archived.`, 'success');
      setArchiving(null);
      router.refresh();
    } catch (e) {
      // Revert on failure.
      setItems((prev) => [target, ...prev]);
      toast(e instanceof Error ? e.message : 'Could not archive supplier.', 'error');
    } finally {
      setBusy(false);
    }
  }

  const { sortKey, sortDir, toggle, sorted } = useSortable(items, 'name', 'asc');

  const SortTh = useSortHeader(sortKey, sortDir, toggle);

  return (
    <div>
      <PageHeader title="Suppliers" description="Vendors used for purchase receipts and stock-in records." actions={canWrite ? <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> New supplier</Button> : null} />
      <FilterBar onSubmit={(e) => { e.preventDefault(); go(); }}>
        <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search supplier name, contact, phone or GSTIN" aria-label="Search suppliers" />
        <Button type="submit" variant="secondary">Search</Button>
        {search ? <Button type="button" variant="ghost" onClick={() => { setSearch(''); go(''); }}>Clear</Button> : null}
      </FilterBar>

      <div className="table-wrap">
        {items.length === 0 ? <EmptyState icon={Building2} title="No suppliers found" description={initial.search ? 'Try another search.' : 'Add your footwear suppliers to record purchases and stock-in.'} action={canWrite && !initial.search ? <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> New supplier</Button> : undefined} /> : (
          <table className="data-table">
            <thead><tr><SortTh k="name" label="Supplier" /><SortTh k="contactPerson" label="Contact person" /><th>Phone / Email</th><th>GSTIN</th><th>Address</th><SortTh k="leadTimeDays" label="Lead time (days)" className="text-right" /><SortTh k="_count.purchases" label="Purchases" className="text-right" /><SortTh k="isActive" label="Status" /><th className="text-right">Actions</th></tr></thead>
            <tbody>
              {sorted.map((s) => (
                <tr key={s.id}>
                  <td><p className="font-semibold text-ink">{s.name}</p></td>
                  <td>{s.contactPerson ?? <span className="text-neutral-400">—</span>}</td>
                  <td className="text-xs">{s.phone ?? '—'}<br /><span className="text-neutral-500">{s.email ?? ''}</span></td>
                  <td className="font-mono text-xs">{s.gstin ?? '—'}</td>
                  <td className="max-w-[240px] text-xs text-neutral-600">{s.address ?? '—'}</td>
                  <td className="text-right tabular-nums">{s.leadTimeDays}</td>
                  <td className="text-right tabular-nums">{s._count.purchases}</td>
                  <td><Badge variant={s.isActive ? 'success' : 'muted'}>{s.isActive ? 'Active' : 'Inactive'}</Badge></td>
                  <td><div className="flex justify-end gap-1">{canWrite ? <Button size="sm" variant="ghost" onClick={() => { setEditing(s); setFormOpen(true); }}><Pencil /> Edit</Button> : null}{canWrite ? <Button size="icon" variant="ghost" onClick={() => setArchiving(s)} aria-label={`Archive ${s.name}`}><Trash2 className="text-red-600" /></Button> : null}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {formOpen ? <SupplierFormDialog key={editing?.id ?? 'new'} supplier={editing} onClose={() => setFormOpen(false)} onSaved={(msg) => { toast(msg, 'success'); setFormOpen(false); router.refresh(); }} /> : null}
      <Dialog open={Boolean(archiving)} onClose={() => setArchiving(null)} title="Archive supplier?" description="The supplier is hidden from new purchase entries. Past purchases are kept." size="sm"
        footer={<><Button variant="secondary" onClick={() => setArchiving(null)}>Cancel</Button><Button variant="destructive" loading={busy} onClick={archive}><Trash2 /> Archive supplier</Button></>}>
        <p className="text-sm text-neutral-700">Archive <span className="font-semibold">{archiving?.name}</span>? This does not change any stock or purchase records.</p>
      </Dialog>
    </div>
  );
}

function SupplierFormDialog({ supplier, onClose, onSaved }: { supplier: SupplierRow | null; onClose: () => void; onSaved: (message: string) => void }) {
  const isEdit = Boolean(supplier);
  const [form, setForm] = React.useState({ name: supplier?.name ?? '', contactPerson: supplier?.contactPerson ?? '', phone: supplier?.phone ?? '', email: supplier?.email ?? '', gstin: supplier?.gstin ?? '', address: supplier?.address ?? '', isActive: supplier?.isActive ?? true, leadTimeDays: String(supplier?.leadTimeDays ?? 7), safetyStockDays: String(supplier?.safetyStockDays ?? 7) });
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof typeof form, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const payload = { name: form.name, contactPerson: form.contactPerson || null, phone: form.phone || null, email: form.email || null, gstin: form.gstin || null, address: form.address || null, isActive: form.isActive, leadTimeDays: Number(form.leadTimeDays), safetyStockDays: Number(form.safetyStockDays) };
      if (isEdit) { await apiFetch(`/api/suppliers/${supplier!.id}`, { method: 'PUT', json: payload }); onSaved('Supplier updated.'); }
      else { await apiFetch('/api/suppliers', { method: 'POST', json: payload }); onSaved('Supplier created.'); }
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save supplier.'); } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title={isEdit ? 'Edit supplier' : 'New supplier'} size="lg">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Supplier name" htmlFor="sup-name" className="sm:col-span-2"><Input id="sup-name" required value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="Contact person" htmlFor="sup-contact"><Input id="sup-contact" value={form.contactPerson} onChange={(e) => set('contactPerson', e.target.value)} /></Field>
          <Field label="Phone" htmlFor="sup-phone"><Input id="sup-phone" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
          <Field label="Email" htmlFor="sup-email"><Input id="sup-email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} /></Field>
          <Field label="GSTIN" htmlFor="sup-gstin"><Input id="sup-gstin" value={form.gstin} onChange={(e) => set('gstin', e.target.value.toUpperCase())} className="font-mono" /></Field>
          <Field label="Address" htmlFor="sup-address" className="sm:col-span-2"><Textarea id="sup-address" rows={2} value={form.address} onChange={(e) => set('address', e.target.value)} /></Field>
          <Field label="Lead time (days)" htmlFor="sup-lead" hint="Used to set the reorder date and the expected delivery date on new purchase orders."><Input id="sup-lead" type="number" min={0} max={365} value={form.leadTimeDays} onChange={(e) => set('leadTimeDays', e.target.value)} /></Field>
          <Field label="Safety stock (days)" htmlFor="sup-safety" hint="Extra days of stock kept for demand changes."><Input id="sup-safety" type="number" min={0} max={365} value={form.safetyStockDays} onChange={(e) => set('safetyStockDays', e.target.value)} /></Field>
        </div>
        {isEdit ? <label className="flex items-center gap-2 text-sm font-medium"><Checkbox checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} /> Supplier is active</label> : null}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>{isEdit ? 'Save changes' : 'Create supplier'}</Button></div>
      </form>
    </Dialog>
  );
}
