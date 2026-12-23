'use client';

import * as React from 'react';
import DashboardLoading from '@/app/(app)/dashboard/loading';
import OrdersLoading from '@/app/(app)/orders/loading';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity, BarChart3, Barcode, Bell, BookOpen, Building2, ChevronDown, ClipboardCheck, Compass, Factory, FileText, FolderOpen, HandCoins, HelpCircle, History, KeyRound, LayoutDashboard, Loader2, LogOut, Menu, Package,
  PackagePlus, PanelLeftClose, PanelLeftOpen, PhoneCall, Printer, QrCode, Receipt, ScanLine, Search, Settings, ShoppingCart, Tags, Truck, Undo2, Users, Warehouse, X,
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
  contacts: PhoneCall,
  documents: FolderOpen,
  'gst-invoices': Receipt,
  invoices: FileText,
  'system-health': Activity,
  products: Package,
  manufacturers: Factory,
  variants: Tags,
  barcodes: Barcode,
  'qr-codes': QrCode,
  'assets': Package,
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

const ICON_BUTTON =
  'inline-flex h-10 w-10 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/20';
const MENU_ITEM =
  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100 focus:bg-neutral-100 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50';
const SEARCH_PLACEHOLDER = 'Search products, SKUs, orders, customers...';

/** True when the path is the menu link or a page under it. */
function matchesHref(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Extra breadcrumb label for pages under a menu link, for example customer details. */
function detailCrumbLabel(pathname: string, itemHref: string): string | null {
  if (!pathname.startsWith(`${itemHref}/`)) return null;
  const rest = pathname.slice(itemHref.length + 1).split('/').filter(Boolean);
  if (rest.length === 0) return null;
  if (itemHref === '/inventory' && rest[0] === 'counts') return 'Stock count';
  if (itemHref === '/products') return 'Product details';
  if (itemHref === '/variants') return 'Variant details';
  if (itemHref === '/customers') return 'Customer details';
  return 'Details';
}

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const index = text.toLowerCase().indexOf(q.toLowerCase());
  if (index < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <mark className="rounded bg-amber-100 px-0.5 text-ink">{text.slice(index, index + q.length)}</mark>
      {text.slice(index + q.length)}
    </>
  );
}

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts.slice(0, 2).map((part) => part[0]!.toUpperCase()).join('');
}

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
  const [searchDialogOpen, setSearchDialogOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [searchResults, setSearchResults] = React.useState<{ title: string; items: { id: string; title: string; subtitle?: string; href: string }[] }[]>([]);
  const [searchLoading, setSearchLoading] = React.useState(false);
  const [searchActive, setSearchActive] = React.useState(-1);
  const [openMenu, setOpenMenu] = React.useState<'help' | 'user' | null>(null);
  const [loggingOut, setLoggingOut] = React.useState(false);
  const [alertCount, setAlertCount] = React.useState(0);
  const [navigating, setNavigating] = React.useState(false);
  const [navigatingTo, setNavigatingTo] = React.useState<string | null>(null);
  React.useEffect(() => {
    setNavigatingTo(null);
  }, [pathname]);
  const navTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const desktopSearchWrapRef = React.useRef<HTMLDivElement>(null);
  const desktopSearchInputRef = React.useRef<HTMLInputElement>(null);
  const helpWrapRef = React.useRef<HTMLDivElement>(null);
  const helpBtnRef = React.useRef<HTMLButtonElement>(null);
  const helpMenuRef = React.useRef<HTMLDivElement>(null);
  const userWrapRef = React.useRef<HTMLDivElement>(null);
  const userBtnRef = React.useRef<HTMLButtonElement>(null);
  const userMenuRef = React.useRef<HTMLDivElement>(null);
  const tour = useTour(TOUR_STEPS.length);

  const searchPanelVisible = searchOpen && searchQuery.trim().length > 0;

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
  const toggleGroup = React.useCallback((key: string) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try { window.localStorage.setItem('ziv_sidebar_groups', JSON.stringify(next)); } catch { /* storage may be blocked */ }
      return next;
    });
  }, []);

    const startNavigating = React.useCallback((href?: string) => {
    setNavigating(true);
    if (href) setNavigatingTo(href);
    if (navTimer.current) clearTimeout(navTimer.current);
    navTimer.current = setTimeout(() => setNavigating(false), 8000);
  }, []);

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

  React.useEffect(() => {
    setOpenMenu(null);
    setSearchOpen(false);
    setSearchDialogOpen(false);
  }, [pathname]);
  React.useEffect(() => { if (tour.isActive) return; setMobileOpen(false); }, [pathname, tour.isActive]);
  React.useEffect(() => {
    setNavigating(false);
    if (navTimer.current) { clearTimeout(navTimer.current); navTimer.current = null; }
  }, [pathname]);
  React.useEffect(() => {
    return () => { if (navTimer.current) clearTimeout(navTimer.current); };
  }, []);

  // Mobile drawer: lock page scroll and close on Escape.
  React.useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMobileOpen(false);
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [mobileOpen]);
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
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpenMenu(null);
        if (window.matchMedia('(min-width: 640px)').matches && desktopSearchInputRef.current) {
          desktopSearchInputRef.current.focus();
          desktopSearchInputRef.current.select();
          setSearchOpen(true);
        } else {
          setSearchDialogOpen(true);
        }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  React.useEffect(() => {
    if (!searchOpen && !searchDialogOpen) return;
    const q = searchQuery.trim();
    if (q.length < 2) { setSearchResults([]); setSearchLoading(false); return; }
    const controller = new AbortController();
    setSearchLoading(true);
    const timer = window.setTimeout(() => {
      apiFetch<{ groups: { title: string; items: { id: string; title: string; subtitle?: string; href: string }[] }[] }>(`/api/search?q=${encodeURIComponent(q)}`, { signal: controller.signal } as never)
        .then((r) => setSearchResults(r.groups))
        .catch(() => {})
        .finally(() => setSearchLoading(false));
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [searchOpen, searchDialogOpen, searchQuery]);
  React.useEffect(() => { setSearchActive(-1); }, [searchQuery, searchResults]);
  // Close the desktop search panel when the user clicks outside it.
  React.useEffect(() => {
    if (!searchOpen) return;
    function onPointerDown(e: PointerEvent) {
      if (desktopSearchWrapRef.current && !desktopSearchWrapRef.current.contains(e.target as Node)) setSearchOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [searchOpen]);
  // Help and account menus: close on outside click or Escape and keep focus on the trigger.
  React.useEffect(() => {
    if (!openMenu) return;
    const wrap = openMenu === 'help' ? helpWrapRef.current : userWrapRef.current;
    const trigger = openMenu === 'help' ? helpBtnRef.current : userBtnRef.current;
    const menu = openMenu === 'help' ? helpMenuRef.current : userMenuRef.current;
    menu?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    function onPointerDown(e: PointerEvent) {
      if (wrap && !wrap.contains(e.target as Node)) setOpenMenu(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpenMenu(null);
        trigger?.focus();
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  const groups = React.useMemo(() => {
    const allowed = (n: { adminOnly?: boolean; permission?: string }) => (n.adminOnly ? user.role === 'ADMIN' : !n.permission || permissions.includes(n.permission));
    return buildMenu(config)
      .map((g) => ({ ...g, items: g.items.filter(allowed) }))
      .filter((g) => g.items.length > 0);
  }, [config, permissions, user.role]);
  const allItems = React.useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const activeItem = React.useMemo(
    () => allItems.filter((n) => matchesHref(pathname, n.href)).sort((a, b) => b.href.length - a.href.length)[0],
    [allItems, pathname],
  );
  const activeGroup = activeItem ? groups.find((g) => g.items.some((i) => i.key === activeItem.key)) : undefined;
  const detailLabel = activeItem ? detailCrumbLabel(pathname, activeItem.href) : null;
  const canScan = config.options.showScanButton && permissions.includes('products.read');

  const pageResults = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [] as { id: string; title: string; subtitle?: string; href: string; group: string }[];
    const pages: { id: string; title: string; subtitle?: string; href: string; group: string }[] = [];
    for (const g of groups) {
      for (const item of g.items) {
        if (item.label.toLowerCase().includes(q) || g.label.toLowerCase().includes(q)) {
          pages.push({ id: `page-${item.key}`, title: item.label, subtitle: g.label, href: item.href, group: 'Pages' });
        }
      }
    }
    return pages;
  }, [groups, searchQuery]);
  const flatResults = React.useMemo(
    () => [
      ...pageResults,
      ...searchResults.flatMap((group) => group.items.map((item) => ({ ...item, group: group.title }))),
    ],
    [pageResults, searchResults],
  );
  const dialogGroups = React.useMemo(
    () => [
      ...(pageResults.length ? [{ title: 'Pages', items: pageResults.map(({ id, title, subtitle, href }) => ({ id, title, subtitle, href })) }] : []),
      ...searchResults,
    ],
    [pageResults, searchResults],
  );

  function openAlerts() {
    setOpenMenu(null);
    router.push('/dashboard#alerts');
  }

  function onSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      setSearchOpen(false);
      e.currentTarget.blur();
      return;
    }
    if (!searchPanelVisible || flatResults.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSearchActive((index) => (index + 1) % flatResults.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSearchActive((index) => (index <= 0 ? flatResults.length - 1 : index - 1));
    } else if (e.key === 'Enter') {
      const item = flatResults[searchActive] ?? flatResults[0];
      if (item) {
        e.preventDefault();
        setSearchOpen(false);
        startNavigating();
        router.push(item.href);
      }
    }
  }

  function onMenuKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'));
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(index + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === 'Tab') {
      setOpenMenu(null);
    }
  }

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

  const renderSidebar = React.useCallback((isCollapsed: boolean) => (
    <div className="app-sidebar flex h-full flex-col text-neutral-300">
      <div className={cn('flex h-16 items-center border-b border-white/10', isCollapsed ? 'justify-center px-2' : 'justify-between px-5')}>
        <Link href="/dashboard" aria-label="Open dashboard" onClick={() => { setMobileOpen(false); startNavigating('/dashboard'); }} >
          <BrandMark variant="light" compact={isCollapsed} word={config.brandWord} initials={config.brandInitials} tagline={config.brandTagline} />
        </Link>
        <button type="button" onClick={() => setMobileOpen(false)} className="rounded-lg p-1.5 text-neutral-400 hover:bg-white/10 lg:hidden" aria-label="Close menu">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
      <nav data-tour="sidebar-nav" className={cn('pb-4 pt-1', isCollapsed ? 'px-2' : 'px-3')} aria-label="Main navigation">
        {groups.map((group) => {
          const groupHasActive = activeGroup?.key === group.key;
          // Keep the group with the current page open, even if it was collapsed.
          // The product tour points at menu items, so keep all groups open during it.
          const groupCollapsed = !isCollapsed && !groupHasActive && !tour.isActive && Boolean(collapsedGroups[group.key]);
          return (
          <div key={group.key} className="pt-4 first:pt-2">
            {isCollapsed ? null : (
              <button type="button" onClick={() => toggleGroup(group.key)} className={cn('flex w-full items-center justify-between px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] hover:text-neutral-300', groupHasActive ? 'text-white' : 'text-neutral-500')} aria-expanded={!groupCollapsed}>
                <span>{group.label}</span>
                <ChevronDown className={cn('h-3 w-3 transition-transform', groupCollapsed ? '-rotate-90' : '')} />
              </button>
            )}
            {!groupCollapsed ? (
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = matchesHref(pathname, item.href);
                const Icon = MENU_ICONS[item.key];
                return (
                  <li key={item.key}>
                    <Link
                      data-tour={item.key === 'products' ? 'menu-products' : item.key === 'orders' ? 'menu-orders' : item.key === 'reports' ? 'menu-reports' : undefined}
                      href={item.href}
                      title={isCollapsed ? item.label : undefined}
                      onClick={() => { setMobileOpen(false); startNavigating(item.href); }}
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
  ), [groups, collapsedGroups, pathname, config, user, footerNote, toggleGroup, startNavigating, activeGroup, tour.isActive]);

  // Keep the sidebar element stable while search text or alerts update, so those keystrokes do not re-render the menu.
  const desktopSidebar = React.useMemo(() => renderSidebar(collapsed), [renderSidebar, collapsed]);
  const mobileSidebar = React.useMemo(() => renderSidebar(false), [renderSidebar]);

  return (
    <div className="min-h-screen bg-paper">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[80] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-ink focus:shadow-lg">Skip to main content</a>
      <aside className={cn('fixed inset-y-0 left-0 z-40 hidden overflow-hidden transition-[width] duration-200 lg:block', collapsed ? 'w-16' : 'w-64')}>{desktopSidebar}</aside>
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-black/50 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside id="mobile-navigation" role="dialog" aria-modal="true" aria-label="Main menu" className="absolute inset-y-0 left-0 w-[270px] max-w-[85vw] animate-drawer-in shadow-2xl">{mobileSidebar}</aside>
        </div>
      ) : null}

      <div className={cn('transition-[padding] duration-200', collapsed ? 'lg:pl-16' : 'lg:pl-64')}>
        <header className="sticky top-0 z-30 border-b border-neutral-200/80 bg-white/95 backdrop-blur-md">
          <div className="flex h-16 items-center gap-2 px-3 sm:gap-3 sm:px-4 lg:px-6">
            {/* Left: mobile menu and desktop sidebar toggle */}
            <div className="flex shrink-0 items-center gap-1">
              <button type="button" onClick={() => setMobileOpen(true)} className={cn(ICON_BUTTON, 'lg:hidden')} aria-label="Open menu" title="Open menu" aria-expanded={mobileOpen} aria-controls="mobile-navigation">
                <Menu className="h-5 w-5" />
              </button>
              <button type="button" onClick={toggleSidebar} className={cn(ICON_BUTTON, 'hidden lg:inline-flex')} aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} title={collapsed ? 'Expand menu' : 'Collapse menu'} aria-expanded={!collapsed}>
                {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
              </button>
            </div>

            {activeItem ? <span className="truncate text-base font-semibold text-ink sm:hidden">{activeItem.label}</span> : null}

            {/* Centre: global search */}
            <div className="flex min-w-0 flex-1 items-center">
              <div ref={desktopSearchWrapRef} className="relative hidden w-full max-w-[400px] sm:block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
                <input
                  ref={desktopSearchInputRef}
                  type="text"
                  role="combobox"
                  aria-label="Global search"
                  aria-expanded={searchPanelVisible}
                  aria-controls="global-search-results"
                  aria-autocomplete="list"
                  aria-activedescendant={searchPanelVisible && searchActive >= 0 ? `search-option-${searchActive}` : undefined}
                  autoComplete="off"
                  spellCheck={false}
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); setSearchOpen(true); }}
                  onFocus={() => setSearchOpen(true)}
                  onKeyDown={onSearchKeyDown}
                  placeholder={SEARCH_PLACEHOLDER}
                  className="h-10 w-full rounded-lg border border-neutral-200 bg-neutral-50 pl-9 pr-16 text-sm text-ink placeholder:text-neutral-400 transition-colors focus:border-neutral-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-ink/10"
                />
                {searchLoading ? (
                  <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-neutral-400" aria-hidden="true" />
                ) : (
                  <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 items-center rounded border border-neutral-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-neutral-500 md:inline-flex">Ctrl K</kbd>
                )}
                {searchPanelVisible ? (
                  <div id="global-search-results" role="listbox" aria-label="Search results" className="absolute left-0 right-0 top-full z-50 mt-2 max-h-[min(70vh,460px)] overflow-y-auto rounded-xl border border-neutral-200 bg-white p-1.5 shadow-lg">
                    {flatResults.map((item, index) => (
                      <Link
                        key={`${item.group}-${item.id}`}
                        id={`search-option-${index}`}
                        href={item.href}
                        role="option"
                        aria-selected={index === searchActive}
                        tabIndex={-1}
                        onMouseEnter={() => setSearchActive(index)}
                        onClick={() => { setSearchOpen(false); startNavigating(); }}
                        className={cn('flex items-start justify-between gap-3 rounded-lg px-2.5 py-2', index === searchActive ? 'bg-neutral-100' : 'hover:bg-neutral-50')}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-ink"><Highlight text={item.title} query={searchQuery} /></span>
                          {item.subtitle ? <span className="block truncate text-xs text-neutral-500">{item.subtitle}</span> : null}
                        </span>
                        <span className="mt-0.5 shrink-0 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">{item.group}</span>
                      </Link>
                    ))}
                    {searchQuery.trim().length < 2 ? (
                      <p className="px-2.5 py-2 text-sm text-neutral-500">Type at least 2 characters to search products, orders and customers.</p>
                    ) : null}
                    {searchQuery.trim().length >= 2 && searchLoading && flatResults.length === 0 ? (
                      <p className="px-2.5 py-2 text-sm text-neutral-500">Searching…</p>
                    ) : null}
                    {searchQuery.trim().length >= 2 && !searchLoading && flatResults.length === 0 ? (
                      <p className="px-2.5 py-2 text-sm text-neutral-500">No matches found.</p>
                    ) : null}
                    <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-neutral-100 px-2.5 pt-2 text-[10px] text-neutral-500">
                      <span>Use arrow keys to move. Press Enter to open. Press Esc to close.</span>
                      {flatResults.length > 0 ? <span>{flatResults.length} result(s)</span> : null}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Right: alerts, scanner, help and account */}
            <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
              <button type="button" onClick={() => setSearchDialogOpen(true)} className={cn(ICON_BUTTON, 'sm:hidden')} aria-label="Search" title="Search (Ctrl+K)">
                <Search className="h-[18px] w-[18px]" />
              </button>

              <button type="button" onClick={openAlerts} className={cn(ICON_BUTTON, 'relative order-3 sm:order-none')} aria-label={alertCount > 0 ? `Alerts, ${alertCount} need attention` : 'Alerts'} title={alertCount > 0 ? `${alertCount} alert(s) need attention` : 'Alerts'}>
                <Bell className="h-[18px] w-[18px]" />
                {alertCount > 0 ? (
                  <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white" aria-hidden="true">
                    {alertCount > 99 ? '99+' : alertCount}
                  </span>
                ) : null}
              </button>

              {canScan ? (
                <>
                  <Link href="/scanner" onClick={() => startNavigating('/scanner')} className="order-2 inline-flex h-10 w-10 items-center justify-center rounded-lg bg-ink text-white transition-colors hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30 focus-visible:ring-offset-2 sm:order-none lg:hidden" aria-label="Scan barcode" title="Scan barcode">
                    <ScanLine className="h-[18px] w-[18px]" />
                  </Link>
                  <Link href="/scanner" onClick={() => startNavigating('/scanner')} className="hidden h-10 items-center gap-2 rounded-lg bg-ink px-3.5 text-sm font-semibold text-white transition-colors hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30 focus-visible:ring-offset-2 lg:inline-flex">
                    <ScanLine className="h-4 w-4" />
                    <span>Scan Barcode</span>
                  </Link>
                </>
              ) : null}

              <div ref={helpWrapRef} className="relative hidden sm:block">
                <button type="button" ref={helpBtnRef} onClick={() => setOpenMenu(openMenu === 'help' ? null : 'help')} className={ICON_BUTTON} aria-label="Help" title="Help" aria-haspopup="menu" aria-expanded={openMenu === 'help'}>
                  <HelpCircle className="h-[18px] w-[18px]" />
                </button>
                {openMenu === 'help' ? (
                  <div ref={helpMenuRef} role="menu" aria-label="Help" onKeyDown={onMenuKeyDown} className="absolute right-0 top-full z-50 mt-2 w-56 max-w-[calc(100vw-1rem)] rounded-xl border border-neutral-200 bg-white p-1.5 shadow-lg">
                    <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => { setOpenMenu(null); tour.start(); }}>
                      <Compass className="h-4 w-4 text-neutral-500" />Product Tour
                    </button>
                    <Link href="/tutorial" role="menuitem" className={MENU_ITEM} onClick={() => { setOpenMenu(null); startNavigating('/tutorial'); }}>
                      <BookOpen className="h-4 w-4 text-neutral-500" />Tutorial
                    </Link>
                  </div>
                ) : null}
              </div>

              <div ref={userWrapRef} className="relative order-4 sm:order-none">
                <button type="button" ref={userBtnRef} onClick={() => setOpenMenu(openMenu === 'user' ? null : 'user')} className="inline-flex h-10 items-center gap-1 rounded-lg px-1 text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/20" aria-label={`Account menu, ${user.name}`} title="Account" aria-haspopup="menu" aria-expanded={openMenu === 'user'}>
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-[11px] font-bold text-white">{initialsOf(user.name)}</span>
                  <ChevronDown className="hidden h-4 w-4 sm:block" aria-hidden="true" />
                </button>
                {openMenu === 'user' ? (
                  <div ref={userMenuRef} role="menu" aria-label="Account" onKeyDown={onMenuKeyDown} className="absolute right-0 top-full z-50 mt-2 w-64 max-w-[calc(100vw-1rem)] rounded-xl border border-neutral-200 bg-white shadow-lg">
                    <div className="border-b border-neutral-100 px-3 py-2.5">
                      <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
                      <p className="truncate text-xs text-neutral-500">{user.roleName}</p>
                      <p className="truncate text-xs text-neutral-400">{user.email}</p>
                    </div>
                    <div className="p-1.5">
                      <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => { setOpenMenu(null); setPwOpen(true); }}>
                        <KeyRound className="h-4 w-4 text-neutral-500" />Change Password
                      </button>
                      <button type="button" role="menuitem" className={MENU_ITEM} disabled={loggingOut} onClick={logout}>
                        <LogOut className="h-4 w-4 text-neutral-500" />{loggingOut ? 'Signing out…' : 'Sign Out'}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </header>
        <main id="main-content" className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
          {activeItem ? (
            <nav aria-label="Breadcrumb" className="mb-4 text-xs text-neutral-500">
              <ol className="flex flex-wrap items-center gap-1.5">
                <li>
                  {activeItem.href === '/dashboard' ? (
                    <span className="font-medium text-ink" aria-current="page">Home</span>
                  ) : (
                    <Link href="/dashboard" className="transition-colors hover:text-ink">Home</Link>
                  )}
                </li>
                {activeGroup && activeGroup.key !== 'home' ? (
                  <><li aria-hidden="true">/</li><li>{activeGroup.label}</li></>
                ) : null}
                {activeItem.href !== '/dashboard' ? (
                  <>
                    <li aria-hidden="true">/</li>
                    <li>
                      {detailLabel ? (
                        <Link href={activeItem.href} className="transition-colors hover:text-ink">{activeItem.label}</Link>
                      ) : (
                        <span className="font-medium text-ink" aria-current="page">{activeItem.label}</span>
                      )}
                    </li>
                  </>
                ) : null}
                {detailLabel ? (
                  <><li aria-hidden="true">/</li><li className="font-medium text-ink" aria-current="page">{detailLabel}</li></>
                ) : null}
              </ol>
            </nav>
          ) : null}
          {navigating && navigatingTo ? (
            navigatingTo.startsWith('/dashboard') ? <DashboardLoading /> :
            navigatingTo.startsWith('/orders') ? <OrdersLoading /> :
            null
          ) : (
            <div className="animate-fade-up">{children}</div>
          )}
        </main>
        {false && navigating ? (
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

      <Dialog open={searchDialogOpen} onClose={() => setSearchDialogOpen(false)} title="Search" description="Find products, SKUs, orders, contacts and documents." size="lg">
        <div className="space-y-3">
          <Input autoFocus value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder={SEARCH_PLACEHOLDER} aria-label="Global search" />
          {dialogGroups.length === 0 && searchQuery.trim().length < 2 ? <p className="text-sm text-neutral-500">Type at least 2 characters to search products, orders and customers.</p> : null}
          {searchLoading && searchQuery.trim().length >= 2 ? <p className="text-sm text-neutral-500">Searching…</p> : null}
          {!searchLoading && dialogGroups.length === 0 && searchQuery.trim().length >= 2 ? <p className="text-sm text-neutral-500">No matches found.</p> : null}
          <div className="max-h-[420px] space-y-4 overflow-auto">
            {dialogGroups.map((group) => (
              <div key={group.title}>
                <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-neutral-400">{group.title}</p>
                <ul className="space-y-1">
                  {group.items.map((item) => (
                    <li key={item.id}>
                      <Link href={item.href} onClick={() => { setSearchDialogOpen(false); startNavigating(item.href); }} className="block rounded-lg border border-neutral-200 bg-white px-3 py-2 hover:bg-neutral-50">
                        <p className="text-sm font-semibold text-ink"><Highlight text={item.title} query={searchQuery} /></p>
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
