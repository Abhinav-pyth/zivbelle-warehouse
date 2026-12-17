import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getAppConfig } from '@/lib/app-config-server';

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const config = await getAppConfig();
  redirect(config.options.landingPath);
}
