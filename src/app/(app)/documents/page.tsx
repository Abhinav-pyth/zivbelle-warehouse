import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { serialize } from '@/lib/utils';
import { listCompanyDocuments } from '@/lib/company-documents';
import { getAppConfig } from '@/lib/app-config-server';
import { DocumentsClient } from './documents-client';

export const metadata: Metadata = { title: 'Company Documents' };
export const dynamic = 'force-dynamic';

export default async function CompanyDocumentsPage() {
  const user = await requirePageUser();
  const canWrite = user.role === 'ADMIN' || user.role === 'WAREHOUSE_MANAGER';
  const [docResult, config] = await Promise.all([listCompanyDocuments(), getAppConfig()]);
  return <DocumentsClient initial={serialize({ items: docResult.items })} canWrite={canWrite} maxMb={config.options.documentsMaxMb} />;
}
