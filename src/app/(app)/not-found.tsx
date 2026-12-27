import Link from 'next/link';
import { ArrowLeft, Home, PackageSearch } from 'lucide-react';

export default function AppNotFound() {
  return (
    <div className="flex min-h-[55vh] flex-col items-center justify-center px-4 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-neutral-200 bg-neutral-50 text-neutral-400">
        <PackageSearch className="h-7 w-7" aria-hidden="true" />
      </div>
      <p className="mt-4 text-xs font-semibold uppercase tracking-widest text-neutral-400">Error 404</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">We could not find that page</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-neutral-500">
        The item may have been deleted, or the link address may be wrong. Check the address, or go back to a list you can use.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <Link href="/dashboard" className="inline-flex h-11 items-center gap-2 rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:bg-neutral-800">
          <Home className="h-4 w-4" aria-hidden="true" />
          Go to dashboard
        </Link>
        <Link href="/products" className="inline-flex h-11 items-center gap-2 rounded-lg border border-neutral-300 px-4 text-sm font-semibold text-ink hover:bg-neutral-100">
          <PackageSearch className="h-4 w-4" aria-hidden="true" />
          Browse products
        </Link>
        <Link href="/inventory" className="inline-flex h-11 items-center gap-2 rounded-lg border border-neutral-300 px-4 text-sm font-semibold text-ink hover:bg-neutral-100">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Inventory
        </Link>
      </div>
    </div>
  );
}
