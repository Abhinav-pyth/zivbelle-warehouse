import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { permissionsFor } from '@/lib/permissions';
import { WorkspaceClient } from './workspace-client';

export const metadata: Metadata = { title: 'Warehouse Workspace' };
export const dynamic = 'force-dynamic';

export default async function WorkspacePage() {
  const user = await requirePageUser();
  return <WorkspaceClient permissions={permissionsFor(user.role)} />;
}
