'use client';

import { useEffect } from 'react';
import Link from 'next/link';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[app] unhandled error', error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-xl font-semibold text-ink">Something went wrong</h1>
      <p className="max-w-md text-sm text-neutral-500">
        An unexpected error occurred. You can try again or return to the dashboard. If the problem continues, contact your administrator.
      </p>
      {error?.digest ? <p className="font-mono text-xs text-neutral-400">Reference: {error.digest}</p> : null}
      <div className="flex gap-2">
        <button onClick={reset} className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-800">
          Try again
        </button>
        <Link href="/dashboard" className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-100">
          Dashboard
        </Link>
      </div>
    </div>
  );
}
