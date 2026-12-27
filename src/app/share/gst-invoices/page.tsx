import type { Metadata } from 'next';
import { listCompanyDocuments } from '@/lib/company-documents';
import { verifyGstShareToken } from '@/lib/gst-share';
import { formatDate } from '@/lib/utils';

export const metadata: Metadata = { title: 'GST Invoices (shared)' };
export const dynamic = 'force-dynamic';

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default async function SharedGstInvoicesPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const ok = await verifyGstShareToken(token ?? null);
  if (!ok) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-2xl font-bold text-neutral-900">This link is not valid</h1>
        <p className="mt-2 text-sm text-neutral-600">The share link is missing, invalid or has been revoked. Ask the sender for a new link.</p>
      </main>
    );
  }
  const docResult = await listCompanyDocuments('GST');
  const docs = docResult.items;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-bold text-neutral-900">GST Invoices</h1>
      <p className="mt-1 text-sm text-neutral-600">Shared read-only list. Files are provided by Zivbelle Inventory Manager.</p>
      {docs.length === 0 ? (
        <p className="mt-6 text-sm text-neutral-500">No GST invoices have been uploaded yet.</p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-xl border border-neutral-200">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">Title</th>
                <th className="px-3 py-2 text-left font-semibold">File</th>
                <th className="hidden px-3 py-2 text-left font-semibold sm:table-cell">Size</th>
                <th className="hidden px-3 py-2 text-left font-semibold sm:table-cell">Uploaded</th>
                <th className="hidden px-3 py-2 text-left font-semibold sm:table-cell">By</th>
                <th className="px-3 py-2 text-left font-semibold">Download</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id} className="border-t border-neutral-200">
                  <td className="px-3 py-2">
                    <p className="font-semibold text-neutral-900">{d.title}</p>
                    {d.description ? <p className="text-xs text-neutral-500">{d.description}</p> : null}
                  </td>
                  <td className="break-all px-3 py-2 text-xs text-neutral-600">{d.fileName}</td>
                  <td className="hidden px-3 py-2 text-xs text-neutral-600 sm:table-cell">{formatSize(d.sizeBytes)}</td>
                  <td className="hidden px-3 py-2 text-xs text-neutral-600 sm:table-cell">{formatDate(d.createdAt, true)}</td>
                  <td className="hidden px-3 py-2 text-xs text-neutral-600 sm:table-cell">{d.uploadedBy?.name ?? 'System'}</td>
                  <td className="px-3 py-2">
                    <a href={`/api/share/gst-invoices/files/${d.id}?token=${encodeURIComponent(token ?? '')}`} className="font-semibold text-neutral-900 underline underline-offset-2" target="_blank" rel="noreferrer">Download</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
