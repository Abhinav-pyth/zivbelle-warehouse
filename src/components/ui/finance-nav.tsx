import { SectionNav } from '@/components/ui/section-nav';

const FINANCE_ITEMS = [
  { href: '/accounts', label: 'Accounts' },
  { href: '/invoices', label: 'Sales invoices' },
  { href: '/gst-invoices', label: 'GST invoices' },
  { href: '/reports', label: 'Reports' },
];

/** Shared finance navigation shown on Accounts, Sales invoices, GST invoices and Reports. */
export function FinanceNav() {
  return <SectionNav items={FINANCE_ITEMS} ariaLabel="Finance pages" />;
}
