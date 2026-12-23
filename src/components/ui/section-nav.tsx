'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

export interface SectionNavItem {
  href: string;
  label: string;
  active?: boolean;
}

/** Shared pill tab style for link tabs and button tabs. */
export function navTabClass(active: boolean) {
  return cn(
    'inline-flex shrink-0 items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors',
    active ? 'border-ink bg-ink text-white' : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400',
  );
}

/** Link-based tabs for related pages. The active tab follows the current path. */
export function SectionNav({ items, className, ariaLabel = 'Section navigation' }: { items: SectionNavItem[]; className?: string; ariaLabel?: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label={ariaLabel} className={cn('mb-5 flex gap-1.5 overflow-x-auto pb-1', className)}>
      {items.map((item) => {
        const path = item.href.split('?')[0];
        const active = item.active ?? (pathname === path || (path !== '/' && pathname.startsWith(`${path}/`)));
        return (
          <Link key={item.href} href={item.href} className={navTabClass(active)} aria-current={active ? 'page' : undefined}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
