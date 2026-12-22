'use client';

export default function OrdersLoading() {
  return (
    <div className="animate-pulse space-y-5" role="status" aria-live="polite" aria-label="Loading orders">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-32 rounded-lg bg-neutral-200" />
          <div className="h-4 w-80 max-w-full rounded bg-neutral-100" />
        </div>
        <div className="flex gap-2">
          <div className="h-10 w-36 rounded-lg bg-neutral-100" />
          <div className="h-10 w-28 rounded-lg bg-neutral-200" />
        </div>
      </div>
      <div className="h-20 rounded-2xl border border-neutral-200 bg-white" />
      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
        <div className="h-11 border-b border-neutral-200 bg-neutral-50" />
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="flex h-14 items-center gap-4 border-b border-neutral-100 px-4 last:border-b-0">
            <div className="h-4 w-28 rounded bg-neutral-200" />
            <div className="h-4 flex-1 rounded bg-neutral-100" />
            <div className="h-4 w-20 rounded bg-neutral-100" />
            <div className="h-4 w-16 rounded bg-neutral-100" />
          </div>
        ))}
      </div>
    </div>
  );
}
