import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { getDashboardData, parseDateRange } from '@/lib/dashboard';
import { getAppConfig } from '@/lib/app-config-server';
import { OverviewClient } from './overview-client';

export const metadata: Metadata = { title: 'Overview' };
export const dynamic = 'force-dynamic';

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const user = await requirePageUser();
  const sp = await searchParams;
  const range = parseDateRange(sp.from, sp.to, 30);
  const [data, config] = await Promise.all([getDashboardData(range), getAppConfig()]);
  return <OverviewClient user={{ name: user.name, roleName: user.roleName }} data={data} announcement={config.announcement} />;
}