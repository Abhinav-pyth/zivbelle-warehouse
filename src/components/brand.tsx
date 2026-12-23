import { cn } from '@/lib/utils';

/** Official Zivbelle logo assets, used exactly as supplied. */
const WHITE_LOGO_SRC = '/white%20logo.png';
const BLACK_LOGO_SRC = '/black%20logo.png';

export function BrandMark({ className, variant = 'dark', compact = false, tagline = 'Inventory Manager' }: {
  className?: string;
  variant?: 'dark' | 'light';
  compact?: boolean;
  word?: string;
  tagline?: string;
  initials?: string;
}) {
  const light = variant === 'light';
  const src = light ? WHITE_LOGO_SRC : BLACK_LOGO_SRC;
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="Zivbelle"
        className={cn('shrink-0 object-contain', compact ? 'h-6' : 'h-9')}
      />
      {!compact && tagline ? (
        <div className="leading-none">
          <div className={cn('mt-1 max-w-[150px] truncate text-[8.5px] font-semibold uppercase tracking-[0.22em]', light ? 'text-neutral-400' : 'text-neutral-500')}>{tagline}</div>
        </div>
      ) : null}
    </div>
  );
}
