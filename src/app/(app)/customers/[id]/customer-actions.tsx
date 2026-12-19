'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Check, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/form';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { formatDate } from '@/lib/utils';

interface FollowUpRow {
  id: string;
  title: string;
  notes: string | null;
  dueDate: string;
  status: string;
  completedAt: string | null;
  createdBy: { name: string } | null;
}

function todayInput() {
  return new Date().toISOString().slice(0, 10);
}

export function CustomerActions({ customerId, notes, followUps, canWrite }: { customerId: string; notes: string | null; followUps: FollowUpRow[]; canWrite: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [noteText, setNoteText] = React.useState(notes ?? '');
  const [savingNotes, setSavingNotes] = React.useState(false);
  const [formOpen, setFormOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState<FollowUpRow | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [busyDelete, setBusyDelete] = React.useState(false);

  async function saveNotes(e: React.FormEvent) {
    e.preventDefault();
    setSavingNotes(true);
    try {
      await apiFetch(`/api/customers/${customerId}`, { method: 'PUT', json: { notes: noteText.trim() || null } });
      toast('Customer notes saved.', 'success');
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not save notes.', 'error');
    } finally {
      setSavingNotes(false);
    }
  }

  async function setStatus(row: FollowUpRow, status: 'OPEN' | 'DONE') {
    setBusyId(row.id);
    try {
      await apiFetch(`/api/followups/${row.id}`, { method: 'PATCH', json: { status } });
      toast(status === 'DONE' ? 'Follow-up marked done.' : 'Follow-up reopened.', 'success');
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not update follow-up.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function deleteFollowUp() {
    if (!deleting) return;
    setBusyDelete(true);
    try {
      await apiFetch(`/api/followups/${deleting.id}`, { method: 'DELETE' });
      toast('Follow-up deleted.', 'success');
      setDeleting(null);
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not delete follow-up.', 'error');
    } finally {
      setBusyDelete(false);
    }
  }

  const today = todayInput();

  return (
    <div className="mb-5 grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Notes</CardTitle>
          <CardDescription>Private notes about this customer (size, preferences, delivery hints).</CardDescription>
        </CardHeader>
        <CardContent>
          {canWrite ? (
            <form onSubmit={saveNotes} className="space-y-3">
              <Textarea
                rows={6}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                maxLength={5000}
                placeholder="Add a note about this customer…"
                aria-label="Customer notes"
              />
              <div className="flex justify-end">
                <Button type="submit" loading={savingNotes}>Save notes</Button>
              </div>
            </form>
          ) : notes ? (
            <p className="whitespace-pre-wrap text-sm text-neutral-700">{notes}</p>
          ) : (
            <p className="text-sm text-neutral-500">No notes yet.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle>Follow-ups</CardTitle>
              <CardDescription>Tasks to call or message this customer.</CardDescription>
            </div>
            {canWrite ? <Button size="sm" onClick={() => setFormOpen(true)}><Plus /> Add follow-up</Button> : null}
          </div>
        </CardHeader>
        <CardContent>
          {followUps.length === 0 ? <p className="text-sm text-neutral-500">No follow-ups yet.</p> : (
            <ul className="space-y-2">
              {followUps.map((f) => {
                const open = f.status === 'OPEN';
                const overdue = open && f.dueDate.slice(0, 10) < today;
                return (
                  <li key={f.id} className="rounded-xl border border-neutral-200 px-3 py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className={open ? 'text-sm font-semibold text-ink' : 'text-sm font-semibold text-neutral-500 line-through'}>{f.title}</p>
                        {f.notes ? <p className="mt-0.5 whitespace-pre-wrap text-xs text-neutral-500">{f.notes}</p> : null}
                        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
                          <span>Due {formatDate(f.dueDate)}</span>
                          {open ? <Badge variant={overdue ? 'danger' : 'warning'}>{overdue ? 'Overdue' : 'Open'}</Badge> : <Badge variant="success">Done</Badge>}
                          {f.createdBy ? <span>· by {f.createdBy.name}</span> : null}
                        </p>
                      </div>
                      {canWrite ? (
                        <div className="flex shrink-0 gap-1">
                          {open ? (
                            <Button size="sm" variant="secondary" loading={busyId === f.id} onClick={() => setStatus(f, 'DONE')}><Check /> Done</Button>
                          ) : (
                            <Button size="sm" variant="ghost" loading={busyId === f.id} onClick={() => setStatus(f, 'OPEN')}><RotateCcw /> Reopen</Button>
                          )}
                          <Button size="icon" variant="ghost" onClick={() => setDeleting(f)} aria-label={`Delete follow-up ${f.title}`}><Trash2 className="text-red-600" /></Button>
                        </div>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {formOpen ? (
        <FollowUpDialog
          customerId={customerId}
          onClose={() => setFormOpen(false)}
          onSaved={() => { toast('Follow-up added.', 'success'); setFormOpen(false); router.refresh(); }}
        />
      ) : null}

      <Dialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete follow-up?"
        description="This removes the task from the customer and the dashboard."
        size="sm"
        footer={<><Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button><Button variant="destructive" loading={busyDelete} onClick={deleteFollowUp}><Trash2 /> Delete follow-up</Button></>}
      >
        <p className="text-sm text-neutral-700">Delete <span className="font-semibold">{deleting?.title}</span>?</p>
      </Dialog>
    </div>
  );
}

function FollowUpDialog({ customerId, onClose, onSaved }: { customerId: string; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = React.useState('');
  const [dueDate, setDueDate] = React.useState(todayInput());
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiFetch('/api/followups', { method: 'POST', json: { customerId, title, dueDate, notes: notes.trim() || null } });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add follow-up.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title="New follow-up" description="The task shows on the dashboard when it is due today or overdue." size="lg">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label="Task" htmlFor="followup-title">
          <Input id="followup-title" required minLength={2} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Call customer about delivery address" />
        </Field>
        <Field label="Due date" htmlFor="followup-due">
          <Input id="followup-due" type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </Field>
        <Field label="Notes (optional)" htmlFor="followup-notes">
          <Textarea id="followup-notes" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Add follow-up</Button>
        </div>
      </form>
    </Dialog>
  );
}
