import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { serialize } from '@/lib/utils';
import { listCompanyDocuments } from '@/lib/company-documents';
import { getAppConfig } from '@/lib/app-config-server';
import { DocumentsClient } from '../documents/documents-client';

export const metadata: Metadata = { title: 'GST Invoices' };
export const dynamic = 'force-dynamic';

export default async function GstInvoicesPage() {
  const user = await requirePageUser();
  const canWrite = user.role === 'ADMIN' || user.role === 'WAREHOUSE_MANAGER';
  const [docResult, config] = await Promise.all([listCompanyDocuments('GST'), getAppConfig()]);
  const documents = docResult.items;
  return (
    <DocumentsClient
      initial={serialize({ items: documents })}
      canWrite={canWrite}
      maxMb={config.options.documentsMaxMb}
      fixedCategory="GST"
    />
  );
}