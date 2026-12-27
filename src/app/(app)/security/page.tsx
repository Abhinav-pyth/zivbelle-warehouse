import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { SecurityClient } from './security-client';

export const metadata: Metadata = { title: 'Security' };

export default async function SecurityPage() {
  await requirePageUser();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Security</h1>
        <p className="mt-1 text-sm text-neutral-500">Manage two-factor authentication for your account.</p>
      </div>
      <SecurityClient />
    </div>
  );
}