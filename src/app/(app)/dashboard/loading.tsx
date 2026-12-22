'use client';

export default function DashboardLoading() {
  return (
    <div className="animate-pulse space-y-5" role="status" aria-live="polite" aria-label="Loading dashboard">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-44 rounded-lg bg-neutral-200" />
          <div className="h-4 w-72 max-w-full rounded bg-neutral-100" />
        </div>
        <div className="h-10 w-56 rounded-lg bg-neutral-100" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-28 rounded-2xl border border-neutral-200 bg-white p-4">
            <div className="h-3 w-24 rounded bg-neutral-100" />
            <div className="mt-4 h-7 w-32 rounded bg-neutral-200" />
            <div className="mt-3 h-3 w-40 rounded bg-neutral-100" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-72 rounded-2xl border border-neutral-200 bg-white" />
        <div className="h-72 rounded-2xl border border-neutral-200 bg-white" />
      </div>
      <div className="h-64 rounded-2xl border border-neutral-200 bg-white" />
    </div>
  );
}
