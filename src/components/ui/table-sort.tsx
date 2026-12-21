'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

export type SortDir = 'asc' | 'desc';

export function useSortHeader(sortKey: string, sortDir: SortDir, toggle: (key: string) => void) {
  return React.useCallback(function SortTh({ k, label, className }: { k: string; label: string; className?: string }) {
    return (
      <th className={cn('cursor-pointer select-none hover:bg-neutral-50', className)} onClick={() => toggle(k)}>
        <span className="inline-flex items-center gap-1">{label}{sortKey === k ? (sortDir === 'asc' ? ' ▲' : ' ▼') : ''}</span>
      </th>
    );
  }, [sortKey, sortDir, toggle]);
}

export function useFilterHeader(colFilters: Record<string, string>, setColFilters: React.Dispatch<React.SetStateAction<Record<string, string>>>) {
  return React.useCallback(function FilterTh({ k, placeholder }: { k: string; placeholder?: string }) {
    return (
      <th className="p-1">
        <input className="w-full rounded border border-neutral-200 bg-transparent px-1.5 py-1 text-xs text-ink placeholder:text-neutral-500 focus:border-ink focus:outline-none" value={colFilters[k] ?? ''} onChange={(e) => setColFilters((f) => ({ ...f, [k]: e.target.value }))} placeholder={placeholder ?? 'Filter'} />
      </th>
    );
  }, [colFilters, setColFilters]);
}
