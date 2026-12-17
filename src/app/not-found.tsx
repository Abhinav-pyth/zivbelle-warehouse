import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-6xl font-bold text-neutral-300">404</p>
      <h1 className="text-xl font-semibold text-ink">Page not found</h1>
      <p className="max-w-md text-sm text-neutral-500">
        The page you are looking for does not exist or has moved. Check the address or go back to the dashboard.
      </p>
      <Link href="/dashboard" className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-800">
        Go to dashboard
      </Link>
    </div>
  );
}
