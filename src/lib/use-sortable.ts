'use client';
import * as React from 'react';

export type SortDir = 'asc' | 'desc';

export function useSortable<T>(items: T[], defaultKey = '', defaultDir: SortDir = 'asc') {
  const [sortKey, setSortKey] = React.useState(defaultKey);
  const [sortDir, setSortDir] = React.useState<SortDir>(defaultDir);

  const toggle = React.useCallback((key: string) => {
    setSortKey((prev) => {
      if (prev === key) {
        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        return prev;
      }
      setSortDir('asc');
      return key;
    });
  }, []);

  const sorted = React.useMemo(() => {
    if (!sortKey) return items;
    const arr = [...items];
    // Supports key paths like 'a.b'.
    const get = (item: unknown, path: string): unknown =>
      path.split('.').reduce<unknown>((value, part) => (value == null ? value : (value as Record<string, unknown>)[part]), item);
    arr.sort((a, b) => {
      const x = get(a, sortKey);
      const y = get(b, sortKey);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      if (typeof x === 'number' && typeof y === 'number') return sortDir === 'asc' ? x - y : y - x;
      return sortDir === 'asc' ? String(x).localeCompare(String(y)) : String(y).localeCompare(String(x));
    });
    return arr;
  }, [items, sortKey, sortDir]);

  return { sortKey, sortDir, toggle, sorted };
}
