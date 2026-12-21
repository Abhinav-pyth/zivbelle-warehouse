'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity, BarChart3, Barcode, Bell, Building2, CalendarDays, ChevronDown, ClipboardCheck, Factory, FileText, FolderOpen, Gauge, HandCoins, KeyRound, LayoutDashboard, LogOut, Menu, Package,
  PackagePlus, PanelLeftClose, PanelLeftOpen, PhoneCall, Printer, Receipt, ScanLine, Search, Settings, ShoppingCart, Tags, Truck, Undo2, Users, Warehouse, X, History,
} from 'lucide-react';
import { BrandMark } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/form';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { buildMenu, type AppConfig, type MenuKey } from '@/lib/app-config';
import { cn } from '@/lib/utils';
import { useTour } from '@/hooks/use-tour';
import { TOUR_STEPS } from '@/lib/tour-steps';
import { APP_VERSION } from '@/lib/version';

const ProductTour = dynamic(() => import('@/components/product-tour').then((m) => m.ProductTour), {
  ssr: false,
  loading: () => null,
});

const MENU_ICONS: Record<MenuKey, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  overview: Gauge,
  contacts: PhoneCall,
  documents: FolderOpen,
  'gst-invoices': Receipt,
  invoices: FileText,
  'system-health': Activity,
  products: Package,
  manufacturers: Factory,
  variants: Tags,
  barcodes: Barcode,
  scanner: ScanLine,
  inventory: Warehouse,
  'stock-in': PackagePlus,
  orders: ShoppingCart,
  customers: Users,
  picking: ClipboardCheck,
  returns: Undo2,
  shipping: Truck,
  suppliers: Building2,
  accounts: HandCoins,
  reports: BarChart3,
  printer: Printer,
  tutorial: FolderOpen,
  audit: History,
  settings: Settings,
};

interface ShellUser { id: string; name: string; email: string; role: string; roleName: string }

export function AppShell({ user, permissions, config, footerNote, children }: {
  user: ShellUser;
  permissions: string[];
  config: AppConfig;
  footerNote: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const [collapsedGroups, setCollapsedGroups] = React.useState<Record<string, boolean>>({});
  const [pwOpen, setPwOpen] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [searchResults, setSearchResults] = React.useState<{ title: string; items: { id: string; title: string; subtitle?: string; href: string }[] }[]>([]);
  const [searchLoading, setSearchLoading] = React.useState(false);
  const [loggingOut, setLoggingOut] = React.useState(false);
  const [today, setToday] = React.useState('');
  const [alertCount, setAlertCount] = React.useState(0);
  const [navigating, setNavigating] = React.useState(false);
  const navTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const tour = useTour(TOUR_STEPS.length);

  React.useEffect(() => {
    try { setCollapsed(window.localStorage.getItem('ziv_sidebar_collapsed') === '1'); } catch { /* storage may be blocked */ }
    try { const raw = window.localStorage.getItem('ziv_sidebar_groups'); if (raw) setCollapsedGroups(JSON.parse(raw)); } catch { /* storage may be blocked */ }
  }, []);

  function toggleSidebar() {
    setCollapsed((prev) => {
      const next = !prev;
      try { window.localStorage.setItem('ziv_sidebar_collapsed', next ? '1' : '0'); } catch { /* storage may be blocked */ }
      return next;
    });
  }
  function toggleGroup(key: string) {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try { window.localStorage.setItem('ziv_sidebar_groups', JSON.stringify(next)); } catch { /* storage may be blocked */ }
      return next;
    });
  }

  // Keep the full sidebar visible while the tour points at menu items
  React.useEffect(() => { if (tour.isActive) setCollapsed(false); }, [tour.isActive]);

  // Open the mobile menu drawer when the tour targets sidebar elements on small screens
  React.useEffect(() => {
    if (!tour.isActive) {
      setMobileOpen(false);
      return;
    }
    if (typeof window === 'undefined' || window.innerWidth >= 1024) return;
    // Steps 0 (dashboard header) does not need the sidebar; steps 1-4 do
    setMobileOpen(tour.currentStep >= 1);
  }, [tour.isActive, tour.currentStep]);

  React.useEffect(() => { if (tour.isActive) return; setMobileOpen(false); }, [pathname, tour.isActive]);
  React.useEffect(() => {
    setNavigating(false);
    if (navTimer.current) { clearTimeout(navTimer.current); navTimer.current = null; }
  }, [pathname]);
  React.useEffect(() => {
    return () => { if (navTimer.current) clearTimeout(navTimer.current); };
  }, []);
  React.useEffect(() => {
    setToday(new Date().toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }));
  }, []);
  React.useEffect(() => {
    let active = true;
    const loadAlerts = () => {
      apiFetch<{ total: number }>('/api/alerts').then((r) => { if (active) setAlertCount(r.total ?? 0); }).catch(() => {});
    };
    loadAlerts();
    const timer = window.setInterval(loadAlerts, 5 * 60 * 1000);
    window.addEventListener('focus', loadAlerts);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', loadAlerts); };
  }, []);
  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(true); }
      if (e.key === 'Escape') setSearchOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  React.useEffect(() => {
    if (!searchOpen) return;
    const q = searchQuery.trim();
    if (q.length < 2) { setSearchResults([]); return; }
    const controller = new AbortController();
    setSearchLoading(true);
    const timer = window.setTimeout(() => {
      apiFetch<{ groups: { title: string; items: { id: string; title: string; subtitle?: string; href: string }[] }[] }>(`/api/search?q=${encodeURIComponent(q)}`, { signal: controller.signal } as never)
        .then((r) => setSearchResults(r.groups))
        .catch(() => {})
        .finally(() => setSearchLoading(false));
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [searchOpen, searchQuery]);

  const allowed = (n: { adminOnly?: boolean; permission?: string }) => (n.adminOnly ? user.role === 'ADMIN' : !n.permission || permissions.includes(n.permission));
  const groups = buildMenu(config)
    .map((g) => ({ ...g, items: g.items.filter(allowed) }))
    .filter((g) => g.items.length > 0);
  const allItems = groups.flatMap((g) => g.items);
  const activeItem = allItems.find((n) => pathname === n.href || pathname.startsWith(`${n.href}/`));
  const ActiveIcon = activeItem ? MENU_ICONS[activeItem.key] : undefined;
  const activeGroup = activeItem ? groups.find((g) => g.items.some((i) => i.key === activeItem.key)) : undefined;
  const PAGE_DESCRIPTIONS: Partial<Record<MenuKey, string>> = {
    dashboard: 'Daily overview and alerts.',
    overview: 'Business overview and key metrics.',
    products: 'Manage products and variants.',
    manufacturers: 'Manage manufacturers.',
    variants: 'Manage product variants.',
    barcodes: 'Generate barcode labels.',
    scanner: 'Scan barcodes for stock and orders.',
    inventory: 'View and adjust stock levels.',
    'stock-in': 'Receive stock and purchases.',
    orders: 'Manage customer orders.',
    picking: 'Pick and pack orders.',
    returns: 'Process returns.',
    shipping: 'Manage shipments and labels.',
    customers: 'Manage customers and profiles.',
    'gst-invoices': 'GST documents and tax records.',
    invoices: 'Sales invoices and payments.',
    suppliers: 'Manage suppliers.',
    accounts: 'Accounts and payments.',
    reports: 'Reports and analytics.',
    contacts: 'Important contacts.',
    documents: 'Company documents.',
    printer: 'Test printer output.',
    audit: 'Audit log.',
    tutorial: 'How to use the system.',
    'system-health': 'System health and diagnostics.',
    settings: 'Users and settings.',
  };
  const activeDescription = activeItem ? PAGE_DESCRIPTIONS[activeItem.key] : undefined;

  async function logout() {
    setLoggingOut(true);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Navigate to login either way; the server clears the cookie.
    }
    router.replace('/login');
    router.refresh();
  }

  const renderSidebar = (isCollapsed: boolean) => (
    <div className="app-sidebar flex h-full flex-col text-neutral-300">
      <div className={cn('flex h-16 items-center border-b border-white/10', isCollapsed ? 'justify-center px-2' : 'justify-between px-5')}>
        <Link href="/dashboard" aria-label="Open dashboard" onClick={() => { setNavigating(true); if (navTimer.current) clearTimeout(navTimer.current); navTimer.current = setTimeout(() => setNavigating(false), 8000); }}>
          <BrandMark variant="light" compact={isCollapsed} word={config.brandWord} initials={config.brandInitials} tagline={config.brandTagline} />
        </Link>
        <button type="button" onClick={() => setMobileOpen(false)} className="rounded-lg p-1.5 text-neutral-400 hover:bg-white/10 lg:hidden" aria-label="Close menu">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
      <nav data-tour="sidebar-nav" className={cn('pb-4 pt-1', isCollapsed ? 'px-2' : 'px-3')} aria-label="Main navigation">
        {groups.map((group) => {
          const groupCollapsed = !isCollapsed && Boolean(collapsedGroups[group.key]);
          return (
          <div key={group.key} className="pt-4 first:pt-2">
            {isCollapsed ? null : (
              <button type="button" onClick={() => toggleGroup(group.key)} className="flex w-full items-center justify-between px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-neutral-500 hover:text-neutral-300" aria-expanded={!groupCollapsed}>
                <span>{group.label}</span>
                <ChevronDown className={cn('h-3 w-3 transition-transform', groupCollapsed ? '-rotate-90' : '')} />
              </button>
            )}
            {!groupCollapsed ? (
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = MENU_ICONS[item.key];
                return (
                  <li key={item.key}>
                    <Link
                      data-tour={item.key === 'products' ? 'menu-products' : item.key === 'orders' ? 'menu-orders' : item.key === 'reports' ? 'menu-reports' : undefined}
                      href={item.href}
                      title={isCollapsed ? item.label : undefined}
                      onClick={() => { setNavigating(true); if (navTimer.current) clearTimeout(navTimer.current); navTimer.current = setTimeout(() => setNavigating(false), 8000); }}
                      className={cn(
                        'group flex items-center gap-3 rounded-lg py-2 text-[13.5px] font-medium transition-all motion-safe:hover:translate-x-0.5',
                        isCollapsed ? 'justify-center px-2' : 'px-3',
                        active ? 'bg-white text-ink shadow-[0_2px_8px_rgba(0,0,0,0.25)]' : 'text-neutral-300 hover:bg-white/[0.08] hover:text-white',
                      )}
                      aria-current={active ? 'page' : undefined}
                    >
                      <Icon className={cn('h-[17px] w-[17px] shrink-0', active ? 'text-ink' : 'text-neutral-400 group-hover:text-white')} />
                      {isCollapsed ? null : <span className="truncate">{item.label}</span>}
                      {!isCollapsed && active ? <span className="ml-auto h-1.5 w-1.5 rounded-full bg-ink animate-fade-in" /> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
            ) : null}
          </div>
        );
        })}
      </nav>
      <div className={cn('border-t border-white/10 py-4', isCollapsed ? 'px-2' : 'px-4')}>
        {isCollapsed ? (
          <div title={`${user.name} · ${user.roleName} · v${APP_VERSION}`} className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-white text-xs font-bold text-ink">{user.name.slice(0, 2).toUpperCase()}</div>
        ) : (
          <>
            <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.05] p-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold text-ink">{user.name.slice(0, 2).toUpperCase()}</div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-white">{user.name}</p>
                <p className="truncate text-[11px] text-neutral-400">{user.roleName} · {user.email}</p>
              </div>
            </div>
            {footerNote ? <p className="mt-3 px-1 text-[10px] leading-relaxed tracking-wide text-neutral-500">{footerNote}</p> : null}
            <p className="mt-1 px-1 text-[10px] font-medium tracking-wide text-neutral-500">Version {APP_VERSION}</p>
          </>
        )}
      </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-paper">
      <aside className={cn('fixed inset-y-0 left-0 z-40 hidden overflow-hidden transition-[width] duration-200 lg:block', collapsed ? 'w-16' : 'w-64')}>{renderSidebar(collapsed)}</aside>
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-black/50 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[270px] max-w-[85vw] animate-drawer-in shadow-2xl">{renderSidebar(false)}</aside>
        </div>
      ) : null}

      <div className={cn('transition-[padding] duration-200', collapsed ? 'lg:pl-16' : 'lg:pl-64')}>
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-neutral-200/80 bg-white/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" onClick={() => setMobileOpen(true)} className="rounded-lg border border-neutral-200 p-2 text-neutral-700 hover:bg-neutral-100 lg:hidden" aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <button type="button" onClick={toggleSidebar} className="hidden rounded-lg border border-neutral-200 p-2 text-neutral-700 hover:bg-neutral-100 lg:inline-flex" aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} title={collapsed ? 'Expand menu' : 'Collapse menu'} aria-expanded={!collapsed}>
              {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
            </button>
            {ActiveIcon ? (
              <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-ink sm:flex"><ActiveIcon className="h-[18px] w-[18px]" /></div>
            ) : null}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{activeItem?.label ?? config.appName}</p>
              <p className="text-[11px] text-neutral-500">{activeDescription ?? `${user.roleName} workspace`}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2">
            {alertCount > 0 ? (
              <button type="button" onClick={() => router.push('/dashboard#alerts')} className="relative inline-flex h-10 items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-100" title="Needs attention">
                <Bell className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Alerts</span>
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{alertCount}</span>
              </button>
            ) : null}
            <button type="button" onClick={() => setSearchOpen(true)} className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-600 transition-colors hover:bg-neutral-100 sm:hidden" title="Search (Ctrl+K)"><Search className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={() => setSearchOpen(true)} className="hidden h-10 items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-100 sm:inline-flex" title="Search (Ctrl+K)"><Search className="h-3.5 w-3.5" /> Search</button>
            <button type="button" onClick={tour.start} className="hidden h-10 items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-100 sm:inline-flex" title="Take a tour"><span className="text-sm font-bold">?</span> Tour</button>
            {today ? <span className="hidden h-9 items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-600 xl:inline-flex"><CalendarDays className="h-3.5 w-3.5 text-neutral-400" />{today}</span> : null}
            {config.options.showScanButton ? (
              <Link href="/scanner" onClick={() => { setNavigating(true); if (navTimer.current) clearTimeout(navTimer.current); navTimer.current = setTimeout(() => setNavigating(false), 8000); }} className="inline-flex h-10 items-center gap-2 rounded-lg bg-ink px-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-neutral-800 sm:px-4">
                <ScanLine className="h-4 w-4" />
                <span className="sm:hidden">Scan</span>
                <span className="hidden sm:inline">Scan Barcode</span>
              </Link>
            ) : null}
            <button type="button" onClick={() => setPwOpen(true)} className="hidden h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-100 sm:inline-flex" title="Change your password">
              <KeyRound className="h-4 w-4" /> Password
            </button>
            <button type="button" onClick={logout} disabled={loggingOut} className="inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-ink disabled:opacity-50" title="Sign out">
              <LogOut className="h-4 w-4" /> <span className="hidden md:inline">Sign out</span>
            </button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
          {activeItem ? (
            <nav aria-label="Breadcrumb" className="mb-4 text-xs text-neutral-500">
              <ol className="flex flex-wrap items-center gap-1.5">
                <li><Link href="/dashboard" className="hover:text-ink">Home</Link></li>
                {activeGroup ? <><li aria-hidden="true">/</li><li>{activeGroup.label}</li></> : null}
                <li aria-hidden="true">/</li>
                <li className="font-medium text-ink" aria-current="page">{activeItem.label}</li>
              </ol>
            </nav>
          ) : null}
          <div key={pathname} className="animate-fade-up">{children}</div>
        </main>
        {navigating ? (
          <div className={cn('fixed bottom-0 right-0 top-16 z-20 flex items-center justify-center bg-white/70 backdrop-blur-sm', collapsed ? 'left-0 lg:left-16' : 'left-0 lg:left-64')} role="status" aria-live="polite" aria-label="Loading">
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-neutral-200 bg-white px-8 py-7 shadow-[0_20px_60px_rgba(0,0,0,0.12)]">
              <div className="relative">
                <div className="h-12 w-12 animate-spin rounded-full border-[3px] border-neutral-200 border-t-ink" />
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-[10px] font-bold tracking-wide text-ink">ZB</span>
                </div>
              </div>
              <div className="space-y-1 text-center">
                <p className="text-sm font-semibold text-ink">Loading…</p>
                <p className="text-xs text-neutral-500">Please wait a moment</p>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <Dialog open={searchOpen} onClose={() => setSearchOpen(false)} title="Search" description="Find products, SKUs, orders, contacts and documents." size="lg">
        <div className="space-y-3">
          <Input autoFocus value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Type at least 2 characters…" />
          {searchLoading ? <p className="text-sm text-neutral-500">Searching…</p> : null}
          {!searchLoading && searchResults.length === 0 && searchQuery.trim().length >= 2 ? <p className="text-sm text-neutral-500">No matches found.</p> : null}
          <div className="max-h-[420px] space-y-4 overflow-auto">
            {searchResults.map((group) => (
              <div key={group.title}>
                <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-neutral-400">{group.title}</p>
                <ul className="space-y-1">
                  {group.items.map((item) => (
                    <li key={item.id}>
                      <Link href={item.href} onClick={() => { setSearchOpen(false); setNavigating(true); if (navTimer.current) clearTimeout(navTimer.current); navTimer.current = setTimeout(() => setNavigating(false), 8000); }} className="block rounded-lg border border-neutral-200 bg-white px-3 py-2 hover:bg-neutral-50">
                        <p className="text-sm font-semibold text-ink">{item.title}</p>
                        {item.subtitle ? <p className="text-xs text-neutral-500">{item.subtitle}</p> : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </Dialog>
      <ChangePasswordDialog open={pwOpen} onClose={() => setPwOpen(false)} onDone={() => toast('Password changed. Other sessions were signed out.', 'success')} />
      {tour.isActive ? (
        <ProductTour
          steps={TOUR_STEPS}
          isActive
          currentStep={tour.currentStep}
          onNext={tour.next}
          onBack={tour.back}
          onSkip={tour.skip}
          onFinish={tour.finish}
        />
      ) : null}
    </div>
  );
}

function ChangePasswordDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (open) { setCurrentPassword(''); setNewPassword(''); setConfirm(''); setError(''); }
  }, [open]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (newPassword !== confirm) { setError('New password and confirmation do not match.'); return; }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) { setError('Use at least 8 characters with a letter and a number.'); return; }
    setLoading(true);
    try {
      await apiFetch('/api/auth/change-password', { method: 'POST', json: { currentPassword, newPassword } });
      onClose();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change password.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Change password" description="Use at least 8 characters with a letter and a number." size="sm">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label="Current password" htmlFor="current-password"><Input id="current-password" type="password" autoComplete="current-password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} /></Field>
        <Field label="New password" htmlFor="new-password"><Input id="new-password" type="password" autoComplete="new-password" required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} /></Field>
        <Field label="Confirm new password" htmlFor="confirm-password"><Input id="confirm-password" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={loading}>Change password</Button>
        </div>
      </form>
    </Dialog>
  );
}
