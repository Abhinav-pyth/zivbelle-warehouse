import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/** The overview page is merged into the dashboard. Keep old links working. */
export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const params = new URLSearchParams();
  if (sp.from) params.set('from', sp.from);
  if (sp.to) params.set('to', sp.to);
  redirect(`/dashboard${params.toString() ? `?${params.toString()}` : ''}`);
}
