import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide', {
  variants: {
    variant: {
      default: 'bg-neutral-900 text-white',
      neutral: 'bg-neutral-100 text-neutral-700',
      outline: 'border border-neutral-300 text-neutral-700',
      success: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
      warning: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200',
      danger: 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-200',
      info: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200',
      muted: 'bg-neutral-100 text-neutral-500',
    },
  },
  defaultVariants: { variant: 'neutral' },
});

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export function statusVariant(status: string): BadgeProps['variant'] {
  const s = String(status ?? '').toUpperCase();
  if (['DELIVERED', 'RESTOCKED', 'APPROVED', 'PAID', 'OK', 'ACTIVE', 'DONE', 'HEALTHY'].includes(s)) return 'success';
  if (['CANCELLED', 'DAMAGED', 'REJECTED', 'FAILED', 'OUT OF STOCK', 'OUT_OF_STOCK', 'OVERDUE', 'ERROR'].includes(s)) return 'danger';
  if (['PENDING', 'LOW STOCK', 'LOW_STOCK', 'SUBMITTED', 'INSPECTED', 'COD', 'CONFIRMED', 'DRAFT', 'UNPAID', 'OPEN', 'REQUESTED', 'PARTIAL'].includes(s)) return 'warning';
  if (['SHIPPED', 'PACKED', 'PICKED', 'RECEIVED', 'SENT', 'PICKING', 'PACKING', 'PROCESSING'].includes(s)) return 'info';
  if (['INACTIVE', 'ARCHIVED', 'NONE'].includes(s)) return 'muted';
  return 'neutral';
}

/** Standard status badge. Shows the stored status with the shared color rules. */
export function StatusBadge({ status, label, className }: { status: string; label?: string; className?: string }) {
  return <Badge variant={statusVariant(status)} className={className}>{label ?? status}</Badge>;
}
