'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Briefcase, Building2, Landmark, Mail, Pencil, Phone, PhoneCall, Plus, Search, Trash2, Truck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch, ClientApiError } from '@/lib/client';
import { EMAIL_ERROR, fieldErrorMap, isValidEmail, isValidPhone, PHONE_ERROR } from '@/lib/validation';
import { cn } from '@/lib/utils';
import { useSortable } from '@/lib/use-sortable';

interface ContactRow {
  id: string; name: string; category: string; role: string | null; company: string | null;
  phone: string; altPhone: string | null; email: string | null; notes: string | null; isActive: boolean; createdAt: string;
}
interface OtherNumber { id: string; source: string; name: string; person: string | null; phone: string | null; email: string | null }

const CATEGORIES: { key: string; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'COURIER', label: 'Courier', icon: Truck },
  { key: 'SUPPLIER', label: 'Supplier', icon: Building2 },
  { key: 'BANK', label: 'Bank', icon: Landmark },
  { key: 'OFFICE', label: 'Office', icon: Briefcase },
  { key: 'STAFF', label: 'Staff', icon: Users },
  { key: 'OTHER', label: 'Other', icon: PhoneCall },
];

function categoryMeta(key: string) {
  return CATEGORIES.find((c) => c.key === key) ?? CATEGORIES[CATEGORIES.length - 1];
}

function telHref(phone: string) {
  return `tel:${phone.replace(/[^0-9+]/g, '')}`;
}

export function ContactsClient({ initial, canWrite }: { initial: { contacts: ContactRow[]; otherNumbers: OtherNumber[] }; canWrite: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [search, setSearch] = React.useState('');
  const [category, setCategory] = React.useState<string>('ALL');
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<ContactRow | null>(null);
  const [deleting, setDeleting] = React.useState<ContactRow | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [items, setItems] = React.useState(initial.contacts);

  React.useEffect(() => { setItems(initial.contacts); }, [initial.contacts]);

  const term = search.trim().toLowerCase();
  const counts = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of items) map[c.category] = (map[c.category] ?? 0) + 1;
    return map;
  }, [items]);

  const { sorted: sortedContacts } = useSortable(items, 'name', 'asc');
  const contacts = sortedContacts.filter((c) => {
    if (category !== 'ALL' && c.category !== category) return false;
    if (!term) return true;
    return [c.name, c.role, c.company, c.phone, c.altPhone, c.email].some((v) => (v ?? '').toLowerCase().includes(term));
  });
  const otherNumbers = initial.otherNumbers.filter((o) => {
    if (!term) return true;
    return [o.source, o.name, o.person, o.phone, o.email].some((v) => (v ?? '').toLowerCase().includes(term));
  });

  async function remove() {
    if (!deleting) return;
    const target = deleting;
    setBusy(true);
    // Optimistic removal from the list.
    setItems((prev) => prev.filter((c) => c.id !== target.id));
    try {
      await apiFetch(`/api/contacts/${target.id}`, { method: 'DELETE' });
      toast(`${target.name} removed from contacts.`, 'success');
      setDeleting(null);
      router.refresh();
    } catch (err) {
      // Revert on failure.
      setItems((prev) => [target, ...prev]);
      toast(err instanceof Error ? err.message : 'Could not delete contact.', 'error');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader
        title="Important Contacts"
        description="All key phone numbers and emails in one place. Add courier, bank, supplier, office and staff numbers here so the team can reach them fast."
        actions={canWrite ? <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> Add contact</Button> : null}
      />

      <Card className="mb-5">
        <CardContent className="space-y-3 px-4 py-3.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, company, role, phone or email" className="pl-9" aria-label="Search contacts" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setCategory('ALL')} className={cn('rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors', category === 'ALL' ? 'border-ink bg-ink text-white' : 'border-neutral-200 bg-white text-neutral-600 hover:border-neutral-400')}>
              All ({items.length})
            </button>
            {CATEGORIES.map((c) => (
              <button key={c.key} type="button" onClick={() => setCategory(c.key)} className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors', category === c.key ? 'border-ink bg-ink text-white' : 'border-neutral-200 bg-white text-neutral-600 hover:border-neutral-400')}>
                <c.icon className="h-3.5 w-3.5" /> {c.label} ({counts[c.key] ?? 0})
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <section aria-label="Saved contacts" className="mb-6">
        {contacts.length === 0 ? (
          <Card>
            <EmptyState
              icon={PhoneCall}
              title={items.length === 0 ? 'No contacts saved yet' : 'No contacts match your search'}
              description={items.length === 0 ? 'Add the numbers your team calls most: courier desk, bank manager, office staff and suppliers.' : 'Try another search or category.'}
              action={canWrite && items.length === 0 ? <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> Add contact</Button> : undefined}
            />
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {contacts.map((c) => {
              const meta = categoryMeta(c.category);
              const Icon = meta.icon;
              return (
                <article key={c.id} className={cn('flex flex-col rounded-2xl border border-neutral-200 bg-white p-4 shadow-card transition-shadow hover:shadow-md', !c.isActive && 'opacity-60')}>
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-ink"><Icon className="h-[18px] w-[18px]" /></div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-[15px] font-semibold text-ink">{c.name}</h3>
                        <Badge variant="outline">{meta.label}</Badge>
                        {!c.isActive ? <Badge variant="muted">Inactive</Badge> : null}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-neutral-500">{[c.role, c.company].filter(Boolean).join(' · ') || '—'}</p>
                    </div>
                    {canWrite ? (
                      <div className="flex shrink-0 gap-0.5">
                        <button type="button" onClick={() => { setEditing(c); setFormOpen(true); }} className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-ink" aria-label={`Edit ${c.name}`}><Pencil className="h-4 w-4" /></button>
                        <button type="button" onClick={() => setDeleting(c)} className="rounded-lg p-1.5 text-neutral-500 hover:bg-red-50 hover:text-red-700" aria-label={`Delete ${c.name}`}><Trash2 className="h-4 w-4" /></button>
                      </div>
                    ) : null}
                  </div>
                  <div className="mt-4 space-y-1.5 text-sm">
                    <a href={telHref(c.phone)} className="inline-flex items-center gap-2 font-semibold text-ink hover:underline"><Phone className="h-4 w-4 text-neutral-500" /> {c.phone}</a>
                    {c.altPhone ? <a href={telHref(c.altPhone)} className="flex items-center gap-2 text-neutral-700 hover:underline"><PhoneCall className="h-4 w-4 text-neutral-400" /> {c.altPhone}</a> : null}
                    {c.email ? <a href={`mailto:${c.email}`} className="flex items-center gap-2 break-all text-neutral-700 hover:underline"><Mail className="h-4 w-4 shrink-0 text-neutral-400" /> {c.email}</a> : null}
                  </div>
                  {c.notes ? <p className="mt-3 rounded-lg bg-neutral-50 px-3 py-2 text-xs leading-relaxed text-neutral-600">{c.notes}</p> : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Numbers saved in other pages</CardTitle>
          <CardDescription>Phone numbers from company details, suppliers, manufacturers and partners. Edit them on their own pages.</CardDescription>
        </CardHeader>
        <CardContent>
          {otherNumbers.length === 0 ? (
            <p className="py-2 text-sm text-neutral-500">No other numbers saved yet.</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {otherNumbers.map((o) => (
                <li key={o.id} className="flex flex-col gap-1.5 rounded-xl border border-neutral-200 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-ink">{o.name}</p>
                      <Badge variant="neutral">{o.source}</Badge>
                    </div>
                    <p className="truncate text-xs text-neutral-500">{o.person || '—'}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {o.phone ? <a href={telHref(o.phone)} className="inline-flex items-center gap-1.5 font-semibold text-ink hover:underline"><Phone className="h-3.5 w-3.5 text-neutral-500" /> {o.phone}</a> : null}
                    {o.email ? <a href={`mailto:${o.email}`} className="inline-flex items-center gap-1.5 text-neutral-600 hover:underline"><Mail className="h-3.5 w-3.5" /> {o.email}</a> : null}
                    {!o.phone && !o.email ? <span className="text-neutral-400">No phone or email</span> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {formOpen ? (
        <ContactFormDialog
          key={editing?.id ?? 'new'}
          contact={editing}
          onClose={() => setFormOpen(false)}
          onSaved={(msg) => { toast(msg, 'success'); setFormOpen(false); router.refresh(); }}
        />
      ) : null}

      <Dialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete contact?"
        description="The number is removed from the Important Contacts page."
        size="sm"
        footer={<><Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button><Button variant="destructive" loading={busy} onClick={remove}><Trash2 /> Delete contact</Button></>}
      >
        <p className="text-sm text-neutral-700">Delete <span className="font-semibold">{deleting?.name}</span> ({deleting?.phone})?</p>
      </Dialog>
    </div>
  );
}

function ContactFormDialog({ contact, onClose, onSaved }: { contact: ContactRow | null; onClose: () => void; onSaved: (message: string) => void }) {
  const isEdit = Boolean(contact);
  const [form, setForm] = React.useState({
    name: contact?.name ?? '',
    category: contact?.category ?? 'OTHER',
    role: contact?.role ?? '',
    company: contact?.company ?? '',
    phone: contact?.phone ?? '',
    altPhone: contact?.altPhone ?? '',
    email: contact?.email ?? '',
    notes: contact?.notes ?? '',
    isActive: contact?.isActive ?? true,
  });
  const [error, setError] = React.useState('');
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof typeof form, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  function validate(): Record<string, string> {
    const errs: Record<string, string> = {};
    if (form.name.trim().length < 2) errs.name = 'Name is too short.';
    if (!form.phone.trim()) errs.phone = 'Phone number is required.';
    else if (!isValidPhone(form.phone)) errs.phone = PHONE_ERROR;
    if (form.altPhone.trim() && !isValidPhone(form.altPhone)) errs.altPhone = PHONE_ERROR;
    if (form.email.trim() && !isValidEmail(form.email)) errs.email = EMAIL_ERROR;
    return errs;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError('');
    const errs = validate();
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      setError('Check the highlighted fields and try again.');
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      const payload = {
        name: form.name.trim(), category: form.category, role: form.role || null, company: form.company || null,
        phone: form.phone.trim(), altPhone: form.altPhone.trim() || null, email: form.email.trim() || null, notes: form.notes || null, isActive: form.isActive,
      };
      if (isEdit) {
        await apiFetch(`/api/contacts/${contact!.id}`, { method: 'PUT', json: payload });
        onSaved('Contact updated.');
      } else {
        await apiFetch('/api/contacts', { method: 'POST', json: payload });
        onSaved('Contact added.');
      }
    } catch (err) {
      if (err instanceof ClientApiError) setFieldErrors(fieldErrorMap(err.details));
      setError(err instanceof Error ? err.message : 'Could not save contact.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={isEdit ? 'Edit contact' : 'Add important contact'} description="These numbers show on the Important Contacts page for all signed-in users." size="md">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="ct-name" error={fieldErrors.name}><Input id="ct-name" required minLength={2} maxLength={120} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Ramesh Courier Desk" /></Field>
          <Field label="Category" htmlFor="ct-cat"><Select id="ct-cat" value={form.category} onChange={(e) => set('category', e.target.value)}>{CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</Select></Field>
          <Field label="Role or relation" htmlFor="ct-role" hint="For example: Bank manager, Delivery boy, Accountant."><Input id="ct-role" maxLength={100} value={form.role} onChange={(e) => set('role', e.target.value)} /></Field>
          <Field label="Company" htmlFor="ct-company"><Input id="ct-company" maxLength={150} value={form.company} onChange={(e) => set('company', e.target.value)} /></Field>
          <Field label="Phone number" htmlFor="ct-phone" error={fieldErrors.phone}><Input id="ct-phone" required maxLength={25} value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+91 98765 43210" /></Field>
          <Field label="Alternate phone" htmlFor="ct-alt" error={fieldErrors.altPhone} hint="Optional."><Input id="ct-alt" maxLength={25} value={form.altPhone} onChange={(e) => set('altPhone', e.target.value)} /></Field>
          <Field label="Email" htmlFor="ct-email" className="sm:col-span-2" error={fieldErrors.email}><Input id="ct-email" type="email" maxLength={200} value={form.email} onChange={(e) => set('email', e.target.value)} /></Field>
          <Field label="Notes" htmlFor="ct-notes" className="sm:col-span-2"><Textarea id="ct-notes" rows={2} maxLength={500} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Pickup timing, extension number, area covered, etc." /></Field>
        </div>
        {isEdit ? <label className="flex items-center gap-2 text-sm font-medium"><Checkbox checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} /> Show this contact as active</label> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" loading={busy} disabled={busy}>{isEdit ? 'Save changes' : 'Add contact'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
