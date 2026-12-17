import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { permissionsFor } from '@/lib/permissions';
import { AppShell } from '@/components/app-shell';
import { getAppConfig, getCompanyInfo } from '@/lib/app-config-server';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const [config, company] = await Promise.all([getAppConfig(), getCompanyInfo()]);
  return (
    <AppShell
      user={{ id: user.id, name: user.name, email: user.email, role: user.role, roleName: user.roleName }}
      permissions={permissionsFor(user.role)}
      config={config}
      footerNote={config.footerNote || company.name}
    >
      {children}
    </AppShell>
  );
}
