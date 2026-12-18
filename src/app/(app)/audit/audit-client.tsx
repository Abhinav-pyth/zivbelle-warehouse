'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { History, RotateCcw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { formatDate } from '@/lib/utils';
import { useSortable } from '@/lib/use-sortable';
import { useSortHeader, useFilterHeader } from '@/components/ui/table-sort';
import { cn } from '@/lib/utils';

interface LogRow {
  id: string; createdAt: string; action: string; entityType: string; entityId: string | null;
  details: unknown; user: { name: string; email: string } | null;
}

const RESTORABLE = new Set(['EXPENSE', 'INVESTMENT', 'ORDER_MONEY', 'BANK_TRANSFER']);

function hasSnapshot(details: unknown) {
  return Boolean(details && typeof details === 'object' && 'snapshot' in (details as Record<string, unknown>));
}

function displayDetails(details: unknown) {
  if (!details || typeof details !== 'object') return details ? JSON.stringify(details) : '—';
  const copy = { ...(details as Record<string, unknown>) };
  delete copy.snapshot;
  return Object.keys(copy).length ? JSON.stringify(copy) : 'Saved record snapshot';
}

export function AuditClient({ logs, initialQuery, initialFrom = '', initialTo = '', canRestore }: { logs: LogRow[]; initialQuery: string; initialFrom?: string; initialTo?: string; canRestore: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [q, setQ] = React.useState(initialQuery);
  const [from, setFrom] = React.useState(initialFrom);
  const [to, setTo] = React.useState(initialTo);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState('');
  const [colFilters, setColFilters] = React.useState<Record<string, string>>({});
  const { sortKey, sortDir, toggle, sorted } = useSortable(logs, 'createdAt', 'desc');
  const filteredLogs = React.useMemo(() => sorted.filter((l) => {
    const get = (k: string) => (colFilters[k] ?? '').trim().toLowerCase();
    if (get('time') && !formatDate(l.createdAt, true).toLowerCase().includes(get('time'))) return false;
    if (get('user') && !`${l.user?.name ?? ''} ${l.user?.email ?? ''}`.toLowerCase().includes(get('user'))) return false;
    if (get('action') && !String(l.action ?? '').toLowerCase().includes(get('action'))) return false;
    if (get('entity') && !`${l.entityType ?? ''} ${l.entityId ?? ''}`.toLowerCase().includes(get('entity'))) return false;
    if (get('details') && !displayDetails(l.details).toLowerCase().includes(get('details'))) return false;
    return true;
  }), [sorted, colFilters]);

  function exportCsv() {
    const header = ['Time', 'User', 'Email', 'Action', 'Entity', 'Entity ID', 'Details'];
    const rows = logs.map((l) => [formatDate(l.createdAt, true), l.user?.name ?? 'System', l.user?.email ?? '', l.action, l.entityType, l.entityId ?? '', JSON.stringify(l.details ?? '')]);
    const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'audit-log.csv'; a.click();
    URL.revokeObjectURL(url);
  }

  function search(e: React.FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    router.push(`/audit${params.toString() ? `?${params.toString()}` : ''}`);
  }

  async function restore(id: string) {
    setBusyId(id); setError('');
    try {
      await apiFetch(`/api/audit-logs/${id}/restore`, { method: 'POST' });
      toast('Deleted record restored. Check Accounts for the restored entry.', 'success');
      router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not restore the record.'); } finally { setBusyId(null); }
  }

  const SortTh = useSortHeader(sortKey, sortDir, toggle);
  const FilterTh = useFilterHeader(colFilters, setColFilters);

  return (
    <div>
      <PageHeader title="Audit Log" description="Who changed what and when. Deleted money records can be restored by an administrator from their saved snapshot." />
      <form onSubmit={search} className="mb-4 flex flex-wrap items-end gap-2">
        <div className="min-w-[220px] flex-1">
          <label htmlFor="audit-q" className="text-xs text-neutral-500">Search by action, entity, record ID or user</label>
          <div className="relative"><Search className="absolute left-2 top-2.5 h-4 w-4 text-neutral-400" /><Input id="audit-q" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="EXPENSE_DELETED, ORDER_MONEY, admin…" /></div>
        </div>
        <div><label className="text-xs text-neutral-500">From</label><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="text-xs text-neutral-500">To</label><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <Button type="submit" variant="secondary">Search</Button>
        <Button type="button" variant="secondary" onClick={exportCsv}>Export CSV</Button>
        {initialQuery || initialFrom || initialTo ? <Button type="button" variant="ghost" onClick={() => { setQ(''); setFrom(''); setTo(''); router.push('/audit'); }}>Clear</Button> : null}
      </form>
      {error ? <div className="mb-3"><Alert variant="error">{error}</Alert></div> : null}
      {logs.length === 0 ? <EmptyState icon={History} title="No audit entries found" description="Try a different search." /> : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><SortTh k="createdAt" label="Time" /><SortTh k="user.name" label="User" /><SortTh k="action" label="Action" /><SortTh k="entityType" label="Entity" /><SortTh k="details" label="Details" />{canRestore ? <th className="text-right">Restore</th> : null}</tr>
              <tr><FilterTh k="time" placeholder="Time" /><FilterTh k="user" placeholder="User" /><FilterTh k="action" placeholder="Action" /><FilterTh k="entity" placeholder="Entity" /><FilterTh k="details" placeholder="Details" />{canRestore ? <th></th> : null}</tr>
            </thead>
            <tbody>
              {filteredLogs.map((l) => {
                const restorable = canRestore && l.action.endsWith('_DELETED') && RESTORABLE.has(l.entityType) && hasSnapshot(l.details);
                return (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap text-xs">{formatDate(l.createdAt, true)}</td>
                    <td className="text-sm">{l.user ? <><span className="font-semibold">{l.user.name}</span><br /><span className="text-xs text-neutral-500">{l.user.email}</span></> : <span className="text-neutral-500">System</span>}</td>
                    <td><span className="font-mono text-xs font-semibold">{l.action}</span></td>
                    <td className="text-xs">{(() => { const href = l.entityType === 'PRODUCT' ? '/products' : l.entityType === 'VARIANT' ? '/variants' : l.entityType === 'INVENTORY' ? '/inventory' : null; return href ? <Link href={href} className="font-semibold hover:underline">{l.entityType}</Link> : <span className="font-semibold">{l.entityType}</span>; })()}{l.entityId ? <span className="block max-w-[140px] truncate font-mono text-[10px] text-neutral-400">{l.entityId}</span> : null}</td>
                    <td className="max-w-[340px] truncate font-mono text-[11px] text-neutral-600" title={JSON.stringify(l.details ?? '')}>{displayDetails(l.details)}</td>
                    {canRestore ? (
                      <td className="text-right">
                        {restorable ? <Button size="sm" variant="secondary" loading={busyId === l.id} onClick={() => restore(l.id)}><RotateCcw /> Restore</Button> : <span className="text-xs text-neutral-400">—</span>}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-neutral-500">Showing up to 200 latest entries. For exports use Reports → User activity report.</p>
    </div>
  );
}
