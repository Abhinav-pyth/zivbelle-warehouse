import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { REPORT_TYPES } from '@/lib/reports';
import { parseDateRange } from '@/lib/dashboard';
import { ReportsClient } from './reports-client';

export const metadata: Metadata = { title: 'Reports' };
export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const user = await requirePageUser('reports.read');
  const range = parseDateRange(undefined, undefined, 30);
  const types = REPORT_TYPES.map(({ type, label, group, financial, needsDates, description }) => ({ type, label, group, financial, needsDates, description }));
  return <ReportsClient types={types} defaultFrom={range.fromParam} defaultTo={range.toParam} canViewFinancial={can(user.role, 'reports.financial')} />;
}
