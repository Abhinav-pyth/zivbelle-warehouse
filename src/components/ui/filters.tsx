'use client';

import * as React from 'react';
import { Search } from 'lucide-react';
import { Input } from './form';
import { Card, CardContent } from './card';
import { cn } from '@/lib/utils';

/** Shared filter bar used above list tables. Put inputs, selects and buttons inside. */
export function FilterBar({ className, children, ...props }: React.FormHTMLAttributes<HTMLFormElement>) {
  return (
    <Card className={cn('mb-4', className)}>
      <CardContent className="px-4 py-3.5">
        <form className="flex flex-wrap items-end gap-2" {...props}>
          {children}
        </form>
      </CardContent>
    </Card>
  );
}

/** Search field with the standard leading icon. */
export const SearchInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <div className={cn('relative min-w-[220px] flex-1', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
      <Input ref={ref} className="pl-9" {...props} />
    </div>
  ),
);
SearchInput.displayName = 'SearchInput';
