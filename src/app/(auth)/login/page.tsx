import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getAppConfig, getCompanyInfo } from '@/lib/app-config-server';
import { BrandMark } from '@/components/brand';
import { LoginForm } from './login-form';
import { Barcode, PackageCheck, ScanLine, ShieldCheck } from 'lucide-react';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect('/');
  const [config, company] = await Promise.all([getAppConfig(), getCompanyInfo()]);
  return (
    <main className="flex min-h-screen bg-white">
      <section className="relative hidden w-[46%] flex-col justify-between overflow-hidden bg-ink p-10 text-white lg:flex">
        <BrandMark variant="light" word={config.brandWord} initials={config.brandInitials} tagline={config.brandTagline} />
        <div className="relative z-10 max-w-md">
          <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.25em] text-neutral-400">{config.appName}</p>
          <h1 className="text-4xl font-bold leading-[1.1] tracking-tight">
            {config.loginTitle}
          </h1>
          {config.loginSubtitle ? (
            <p className="mt-5 text-[15px] leading-relaxed text-neutral-300">{config.loginSubtitle}</p>
          ) : null}
          <div className="mt-9 grid grid-cols-2 gap-3">
            {[
              { icon: Barcode, title: '50 × 25 mm labels', text: 'Code 128 labels for shoe boxes' },
              { icon: ScanLine, title: 'USB + camera scan', text: 'Fast, hands-free repeated scanning' },
              { icon: PackageCheck, title: 'Pick, pack, dispatch', text: 'Wrong-SKU scans are blocked' },
              { icon: ShieldCheck, title: 'Ledgered stock', text: 'Every change is recorded and traceable' },
            ].map((f) => (
              <div key={f.title} className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                <f.icon className="mb-2.5 h-5 w-5 text-neutral-300" />
                <p className="text-sm font-semibold">{f.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-neutral-400">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
        <p className="relative z-10 text-xs text-neutral-500">{company.name}{company.address ? ` · ${company.address}` : ''}</p>
        <div className="pointer-events-none absolute -bottom-28 -right-28 h-[420px] w-[420px] rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -bottom-10 -right-10 h-[240px] w-[240px] rounded-full border border-white/10" />
      </section>

      <section className="flex flex-1 flex-col items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <BrandMark word={config.brandWord} initials={config.brandInitials} tagline={config.brandTagline} />
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-neutral-500">{config.appName}</p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-ink">Sign in to your workspace</h2>
          <p className="mt-1.5 text-sm text-neutral-500">Use the account given by your administrator.</p>
          <div className="mt-7">
            <LoginForm landingPath={config.options.landingPath} />
          </div>
          <p className="mt-8 text-xs leading-relaxed text-neutral-500">
            Access is logged. Contact an administrator if you cannot sign in or need a different role.
          </p>
        </div>
      </section>
    </main>
  );
}
