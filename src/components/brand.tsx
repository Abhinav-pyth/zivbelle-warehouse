import { cn } from '@/lib/utils';

/**
 * Typographic monogram and wordmark. Brand text comes from app config (Settings → App configuration or config file).
 */
export function BrandMark({ className, variant = 'dark', compact = false, word = 'ZIVBELLE', tagline = 'Inventory Manager', initials = 'ZB' }: {
  className?: string;
  variant?: 'dark' | 'light';
  compact?: boolean;
  word?: string;
  tagline?: string;
  initials?: string;
}) {
  const light = variant === 'light';
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <div className={cn('flex h-9 min-w-9 shrink-0 items-center justify-center rounded-lg border px-1 text-[13px] font-black tracking-tighter', light ? 'border-white/25 bg-white text-ink' : 'border-ink bg-ink text-white')}>
        {initials || 'ZB'}
      </div>
      {!compact ? (
        <div className="leading-none">
          <div className={cn('max-w-[150px] truncate text-[15px] font-black tracking-[0.18em]', light ? 'text-white' : 'text-ink')}>{word}</div>
          {tagline ? <div className={cn('mt-1 max-w-[150px] truncate text-[8.5px] font-semibold uppercase tracking-[0.22em]', light ? 'text-neutral-400' : 'text-neutral-500')}>{tagline}</div> : null}
        </div>
      ) : null}
    </div>
  );
}
