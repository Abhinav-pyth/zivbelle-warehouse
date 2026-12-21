import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getAppConfig } from '@/lib/app-config-server';

export default async function HomePage() {
  const [user, config] = await Promise.all([getCurrentUser(), getAppConfig()]);
  if (!user) redirect('/login');
  redirect(config.options.landingPath);
}
