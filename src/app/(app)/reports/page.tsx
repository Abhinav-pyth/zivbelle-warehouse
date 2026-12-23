import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { REPORT_TYPES } from '@/lib/reports';
import { parseDateRange } from '@/lib/dashboard';
import { ReportsClient } from './reports-client';

export const metadata: Metadata = { title: 'Reports' };
export const dynamic = 'force-dynamic';

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ type?: string; from?: string; to?: string; search?: string }> }) {
  const user = await requirePageUser('reports.read');
  const sp = await searchParams;
  const range = parseDateRange(sp.from, sp.to, 30);
  const types = REPORT_TYPES.map(({ type, label, group, financial, needsDates, description }) => ({ type, label, group, financial, needsDates, description }));
  const canViewFinancial = can(user.role, 'reports.financial');
  const requested = REPORT_TYPES.find((r) => r.type === (sp.type ?? '').trim());
  const initialType = requested && (!requested.financial || canViewFinancial) ? requested.type : 'inventory-current';
  return (
    <ReportsClient
      types={types}
      defaultFrom={range.fromParam}
      defaultTo={range.toParam}
      canViewFinancial={canViewFinancial}
      initialType={initialType}
      initialFrom={range.fromParam}
      initialTo={range.toParam}
      initialSearch={(sp.search ?? '').trim()}
    />
  );
}
