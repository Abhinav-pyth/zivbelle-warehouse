import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { getDashboardData, parseDateRange } from '@/lib/dashboard';
import { getAppConfig } from '@/lib/app-config-server';
import { DashboardClient } from './dashboard-client';

export const metadata: Metadata = { title: 'Dashboard' };
export const dynamic = 'force-dynamic';
export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; denied?: string }> }) {
  const user = await requirePageUser();
  const sp = await searchParams;
  const range = parseDateRange(sp.from, sp.to, 30);
  const [data, config] = await Promise.all([getDashboardData(range), getAppConfig()]);
  return <DashboardClient user={{ name: user.name, roleName: user.roleName }} data={data} denied={sp.denied === '1'} announcement={config.announcement} />;
}
