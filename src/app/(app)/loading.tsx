export default function AppLoading() {
  return (
    <div className="animate-pulse space-y-5" role="status" aria-live="polite" aria-label="Loading page">
      <div className="space-y-2">
        <div className="h-7 w-48 rounded-lg bg-neutral-200" />
        <div className="h-4 w-80 max-w-full rounded bg-neutral-100" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-24 rounded-2xl border border-neutral-200 bg-white" />
        <div className="h-24 rounded-2xl border border-neutral-200 bg-white" />
        <div className="h-24 rounded-2xl border border-neutral-200 bg-white" />
      </div>
      <div className="h-72 rounded-2xl border border-neutral-200 bg-white" />
    </div>
  );
}
