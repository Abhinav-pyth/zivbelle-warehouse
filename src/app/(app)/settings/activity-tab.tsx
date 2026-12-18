'use client';

import { Activity } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { formatDate } from '@/lib/utils';
import type { LogRow } from './settings-types';

export function ActivityTab({ logs }: { logs: LogRow[] }) {
  return (
    <Card>
      <CardHeader><CardTitle>Recent activity</CardTitle><CardDescription>Last 40 important actions. Use Reports → User activity report for the full searchable audit trail and exports.</CardDescription></CardHeader>
      <CardContent>
        {logs.length === 0 ? <EmptyState icon={Activity} title="No activity yet" /> : (
          <div className="overflow-x-auto rounded-xl border border-neutral-200">
            <table className="data-table">
              <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap text-xs">{formatDate(l.createdAt, true)}</td>
                    <td className="text-sm">{l.user ? <><span className="font-semibold">{l.user.name}</span><br /><span className="text-xs text-neutral-500">{l.user.email}</span></> : <span className="text-neutral-500">System / Public</span>}</td>
                    <td><span className="font-mono text-xs font-semibold">{l.action}</span></td>
                    <td className="text-xs">{l.entityType}{l.entityId ? <span className="block max-w-[150px] truncate font-mono text-[10px] text-neutral-400">{l.entityId}</span> : null}</td>
                    <td className="max-w-[360px] truncate font-mono text-[11px] text-neutral-600" title={l.details ? JSON.stringify(l.details) : ''}>{l.details ? JSON.stringify(l.details) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
