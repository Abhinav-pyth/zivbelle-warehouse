'use client';

import * as React from 'react';
import Link from 'next/link';
import { CalendarDays, Download, FileSpreadsheet, FileText, Lock, RefreshCw, Search, Sheet } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { FinanceNav } from '@/components/ui/finance-nav';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, Spinner } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch, downloadFrom } from '@/lib/client';
import { cn } from '@/lib/utils';

interface ReportTypeInfo { type: string; label: string; group: string; financial: boolean; needsDates: boolean; description: string }
interface ReportResult { type: string; title: string; description: string; financial: boolean; columns: { key: string; label: string }[]; rows: Record<string, string | number | null>[]; from: string | null; to: string | null; generatedAt: string; search: string }

const PREVIEW_LIMIT = 200;

export function ReportsClient({ types, defaultFrom, defaultTo, canViewFinancial, initialType, initialFrom, initialTo, initialSearch }: { types: ReportTypeInfo[]; defaultFrom: string; defaultTo: string; canViewFinancial: boolean; initialType?: string; initialFrom?: string; initialTo?: string; initialSearch?: string }) {
  const { toast } = useToast();
  const initialRef = React.useRef({ type: initialType ?? 'inventory-current', from: initialFrom ?? defaultFrom, to: initialTo ?? defaultTo, search: initialSearch ?? '' });
  const [selected, setSelected] = React.useState(initialRef.current.type);
  const [from, setFrom] = React.useState(initialRef.current.from);
  const [to, setTo] = React.useState(initialRef.current.to);
  const [search, setSearch] = React.useState(initialRef.current.search);
  const [report, setReport] = React.useState<ReportResult | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [exporting, setExporting] = React.useState<string | null>(null);
  const meta = types.find((t) => t.type === selected)!;

  function query(extra: Record<string, string> = {}) {
    const p = new URLSearchParams({ type: selected, from, to, ...(search.trim() ? { search: search.trim() } : {}), ...extra });
    return p.toString();
  }

  const load = React.useCallback(async (nextType: string, f: string, t: string, s: string) => {
    setLoading(true); setError('');
    try {
      const p = new URLSearchParams({ type: nextType, from: f, to: t, ...(s.trim() ? { search: s.trim() } : {}) });
      const res = await apiFetch<ReportResult>(`/api/reports?${p.toString()}`);
      setReport(res);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load report.'); setReport(null); } finally { setLoading(false); }
  }, []);

  React.useEffect(() => {
    const init = initialRef.current;
    void load(init.type, init.from, init.to, init.search);
  }, [load]);

  function syncUrl(type: string, f: string, t: string, s: string) {
    const params = new URLSearchParams();
    params.set('type', type);
    const info = types.find((x) => x.type === type);
    if (info?.needsDates) { if (f) params.set('from', f); if (t) params.set('to', t); }
    if (s.trim()) params.set('search', s.trim());
    window.history.replaceState(null, '', `/reports?${params.toString()}`);
  }

  function choose(type: string) {
    const info = types.find((t) => t.type === type);
    if (!info) return;
    if (info.financial && !canViewFinancial) { toast('Your role cannot view financial reports.', 'warning'); return; }
    setSelected(type); setSearch(''); setReport(null);
    syncUrl(type, from, to, '');
    void load(type, from, to, '');
  }

  async function runExport(format: 'csv' | 'xlsx' | 'pdf') {
    if (!report) return;
    setExporting(format);
    try {
      await downloadFrom(`/api/reports?${query({ format })}`, {}, `zivbelle-${selected}.${format}`);
      toast(`${format.toUpperCase()} export downloaded with ${report.rows.length} row(s).`, 'success');
    } catch (err) { toast(err instanceof Error ? err.message : 'Export failed.', 'error'); } finally { setExporting(null); }
  }

  const groups = [...new Set(types.map((t) => t.group))];
  const preview = report ? report.rows.slice(0, PREVIEW_LIMIT) : [];

  return (
    <div>
      <PageHeader title="Reports" description="Operational and stock reports with CSV, Excel and printable PDF exports. Date filters apply to time-based reports." />
      <FinanceNav />
      <div className="grid gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
        <aside>
          <Card className="xl:sticky xl:top-20">
            <CardContent className="p-3">
              {groups.map((group) => (
                <div key={group} className="mb-4 last:mb-0">
                  <p className="mb-1.5 px-2 text-[10px] font-bold uppercase tracking-[0.14em] text-neutral-400">{group}</p>
                  <ul className="space-y-0.5">
                    {types.filter((t) => t.group === group).map((t) => {
                      const locked = t.financial && !canViewFinancial;
                      return (
                        <li key={t.type}>
                          <button type="button" disabled={locked} title={locked ? 'Financial reports need manager or administrator permission.' : t.description} onClick={() => choose(t.type)}
                            className={cn('flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors', selected === t.type ? 'bg-ink text-white' : 'text-neutral-700 hover:bg-neutral-100', locked && 'cursor-not-allowed opacity-45')}>
                            <span>{t.label}</span>{locked ? <Lock className="h-3.5 w-3.5 shrink-0" /> : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </CardContent>
          </Card>
        </aside>

        <div className="min-w-0 space-y-4">
          <Card>
            <CardContent className="space-y-3 px-4 py-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-ink">{meta.label}</h2>
                  <p className="mt-0.5 text-sm text-neutral-500">{meta.description}{meta.financial ? ' Financial report.' : ''}</p>
                </div>
                {meta.group === 'Accounts' ? (
                  <Link href={meta.type === 'gst-summary' ? '/gst-invoices' : meta.type === 'expenses' ? '/accounts?tab=expenses' : '/accounts'} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
                    {meta.type === 'gst-summary' ? 'Open GST invoices' : meta.type === 'expenses' ? 'Open Accounts expenses' : 'Open Accounts'}
                  </Link>
                ) : null}
              </div>
              <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); syncUrl(selected, from, to, search); void load(selected, from, to, search); }}>
                {meta.needsDates ? (
                  <>
                    <div><label htmlFor="rep-from" className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-neutral-500">From</label><Input id="rep-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-[146px]" /></div>
                    <div><label htmlFor="rep-to" className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-neutral-500">To</label><Input id="rep-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-[146px]" /></div>
                  </>
                ) : <p className="pb-2 text-xs text-neutral-500"><CalendarDays className="mr-1 inline h-3.5 w-3.5" /> This report always shows live data; dates are not used.</p>}
                <div className="relative min-w-[170px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter by SKU, product, order…" className="h-9 pl-9" aria-label="Filter report rows" /></div>
                <Button type="submit" size="sm" className="h-9" loading={loading}><RefreshCw /> Run report</Button>
              </form>
              <div className="flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-3">
                <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">Export</span>
                <Button size="sm" variant="secondary" loading={exporting === 'csv'} disabled={!report || Boolean(exporting)} onClick={() => runExport('csv')}><Download /> CSV</Button>
                <Button size="sm" variant="secondary" loading={exporting === 'xlsx'} disabled={!report || Boolean(exporting)} onClick={() => runExport('xlsx')}><FileSpreadsheet /> Excel (.xlsx)</Button>
                <Button size="sm" variant="secondary" loading={exporting === 'pdf'} disabled={!report || Boolean(exporting)} onClick={() => runExport('pdf')}><FileText /> PDF (printable)</Button>
                {report ? <span className="ml-auto text-xs text-neutral-500">{report.rows.length} row(s) · generated {new Date(report.generatedAt).toLocaleTimeString('en-IN')}</span> : null}
              </div>
            </CardContent>
          </Card>

          {error ? <Alert variant="error">{error}</Alert> : null}

          {loading && !report ? (
            <Card><CardContent><div className="flex items-center justify-center gap-2 py-14 text-sm text-neutral-500"><Spinner /> Loading report…</div></CardContent></Card>
          ) : report ? (
            <>
              {report.rows.length > PREVIEW_LIMIT ? <Alert variant="info">Preview shows the first {PREVIEW_LIMIT} of {report.rows.length} rows. CSV, Excel and PDF exports include all rows.</Alert> : null}
              <div className="table-wrap max-h-[620px] overflow-auto">
                {report.rows.length === 0 ? <EmptyState icon={FileSpreadsheet} title="No records found" description="No data matches this report for the selected filters and dates." /> : (
                  <table className="data-table">
                    <thead className="sticky top-0 z-10"><tr>{report.columns.map((c) => <th key={c.key} className="whitespace-nowrap">{c.label}</th>)}</tr></thead>
                    <tbody>
                      {preview.map((row, ri) => (
                        <tr key={ri}>{report.columns.map((c) => {
                          const v = row[c.key];
                          const isNum = typeof v === 'number';
                          return <td key={c.key} className={cn('max-w-[340px] truncate', isNum ? 'text-right tabular-nums' : '')} title={String(v ?? '')}>{v === null || v === '' ? <span className="text-neutral-300">—</span> : String(v)}</td>;
                        })}</tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <p className="text-xs text-neutral-500">Report: {report.title}{report.from && report.to ? ` · ${report.from} to ${report.to}` : ''}{report.search ? ` · search “${report.search}”` : ''}. PDF reports are landscape A4 for printing. For large data sets, use Excel.</p>
            </>
          ) : !error ? <Card><CardContent><EmptyState icon={Sheet} title="Choose a report and run it" /></CardContent></Card> : null}
        </div>
      </div>
    </div>
  );
}
