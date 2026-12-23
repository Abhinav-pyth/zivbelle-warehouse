import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { can, permissionsFor } from '@/lib/permissions';
import { getDashboardData, parseDateRange } from '@/lib/dashboard';
import { getAppConfig } from '@/lib/app-config-server';
import { DashboardClient } from './dashboard-client';

export const metadata: Metadata = { title: 'Dashboard' };
export const dynamic = 'force-dynamic';
export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; denied?: string }> }) {
  const user = await requirePageUser();
  const sp = await searchParams;
  const range = parseDateRange(sp.from, sp.to, 30);
  const includeFinancial = can(user.role, 'reports.financial');
  const [data, config] = await Promise.all([getDashboardData(range, includeFinancial), getAppConfig()]);
  return <DashboardClient user={{ name: user.name, roleName: user.roleName, role: user.role }} data={data} denied={sp.denied === '1'} announcement={config.announcement} includeFinancial={includeFinancial} permissions={permissionsFor(user.role)} />;
}
