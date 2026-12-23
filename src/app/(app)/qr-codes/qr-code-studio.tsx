'use client';

import * as React from 'react';
import { Download, FileDown, Printer, QrCode, Save, Search, Trash2, Copy } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { Dialog } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';
import { apiFetch, downloadFrom } from '@/lib/client';
import { cn } from '@/lib/utils';
import type { CompanyInfo } from '@/lib/app-config-server';
import { DEFAULT_WHATSAPP_MESSAGE } from '@/lib/qr-defaults';

interface QrItem {
  id: string;
  title: string;
  type: string;
  category: string | null;
  payload: string;
  destinationUrl: string | null;
  description: string | null;
  foregroundColor: string;
  backgroundColor: string;
  errorCorrectionLevel: string;
  size: number;
  logoEnabled: boolean;
  isActive: boolean;
  isTracked: boolean;
  isShared?: boolean;
  approvalStatus?: string;
  variantBUrl?: string | null;
  variantBWeight?: number;
  language?: string;
  trackingCode: string | null;
  clickCount: number;
  createdAt: string;
  createdBy?: { name: string; email: string } | null;
}

const TYPES = [
  { value: 'INSTAGRAM', label: 'Instagram profile' },
  { value: 'FACEBOOK', label: 'Facebook page' },
  { value: 'YOUTUBE', label: 'YouTube channel' },
  { value: 'WHATSAPP', label: 'WhatsApp Business chat' },
  { value: 'WEBSITE', label: 'Website URL' },
  { value: 'GOOGLE_MAPS', label: 'Google Maps location' },
  { value: 'VCARD', label: 'Contact card (vCard)' },
  { value: 'CUSTOM', label: 'Custom URL' },
];

function emptyForm(company?: CompanyInfo) {
  return {
  title: '',
  type: 'WEBSITE',
  category: '',
  description: '',
  destinationUrl: '',
  whatsappPhone: company?.whatsappPhone ?? '',
  whatsappMessage: company?.whatsappMessage ?? DEFAULT_WHATSAPP_MESSAGE,
  vcardFirst: '',
  vcardLast: '',
  vcardPhone: '',
  vcardEmail: '',
  vcardOrg: '',
  vcardWebsite: '',
  foregroundColor: '#000000',
  backgroundColor: '#FFFFFF',
  errorCorrectionLevel: 'M',
  size: 512,
  logoEnabled: false,
  isTracked: false,
  isShared: false,
  variantBUrl: '',
  variantBWeight: 0,
  language: 'en',
  };
}

export function QrCodeStudio({ initialItems, initialTotal, initialActive, company }: { initialItems: QrItem[]; initialTotal: number; initialActive: number; company?: CompanyInfo }) {
  const { toast } = useToast();
  const [items, setItems] = React.useState<QrItem[]>(initialItems);
  const [libraryLoading, setLibraryLoading] = React.useState(false);
  const [total, setTotal] = React.useState(initialTotal);
  const [activeCount, setActiveCount] = React.useState(initialActive);
  const [search, setSearch] = React.useState('');
  React.useEffect(() => {
    fetch('/api/qr/logo', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data?.url) setBrandLogoUrl(data.url); })
      .catch(() => undefined);
  }, []);
  const [typeFilter, setTypeFilter] = React.useState('all');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [visibilityFilter, setVisibilityFilter] = React.useState('all');
  const [approvalFilter, setApprovalFilter] = React.useState('all');
  const [page, setPage] = React.useState(1);
  const [pageSize] = React.useState(20);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [form, setForm] = React.useState(() => emptyForm(company));
  const [busy, setBusy] = React.useState(false);
  const [brandLogoUrl, setBrandLogoUrl] = React.useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = React.useState(true);
  const [analyticsId, setAnalyticsId] = React.useState<string | null>(null);
  const [placementId, setPlacementId] = React.useState<string | null>(null);
  const [placementTemplate, setPlacementTemplate] = React.useState<'label' | 'card' | 'flyer' | 'poster' | 'product-tag' | 'shelf-label'>('label');
  const [analyticsData, setAnalyticsData] = React.useState<{ total: number; days: { date: string; count: number }[]; sources: { name: string; count: number }[]; devices: { name: string; count: number }[]; variants: { name: string; count: number }[] } | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [previewError, setPreviewError] = React.useState('');
  const [selected, setSelected] = React.useState<Record<string, boolean>>({});
  const [step, setStep] = React.useState(1);
  const hasLibraryFilters = Boolean(search.trim() || typeFilter !== 'all' || statusFilter !== 'all' || visibilityFilter !== 'all' || approvalFilter !== 'all');

  function nextStep() {
    if (step === 1) {
      if (!form.title.trim()) {
        toast('Enter a QR title.', 'error');
        return;
      }
      if (['INSTAGRAM', 'FACEBOOK', 'YOUTUBE', 'WEBSITE', 'GOOGLE_MAPS', 'CUSTOM'].includes(form.type) && !form.destinationUrl.trim()) {
        toast('Enter the destination URL.', 'error');
        return;
      }
      if (form.type === 'WHATSAPP' && !form.whatsappPhone.trim()) {
        toast('Enter the WhatsApp phone number.', 'error');
        return;
      }
      if (form.type === 'VCARD' && !form.vcardFirst.trim()) {
        toast('Enter the contact first name.', 'error');
        return;
      }
    }
    setStep((value) => Math.min(3, value + 1));
  }

  function previousStep() {
    setStep((value) => Math.max(1, value - 1));
  }

  const setField = (key: string, value: unknown) => setForm((prev) => ({ ...prev, [key]: value }));

  const loadLibrary = React.useCallback(async (nextPage = page) => {
    setLibraryLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (typeFilter !== 'all') params.set('type', typeFilter);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (visibilityFilter !== 'all') params.set('visibility', visibilityFilter);
    if (approvalFilter !== 'all') params.set('approval', approvalFilter);
    params.set('page', String(nextPage));
    params.set('pageSize', String(pageSize));
    try {
      const data = await apiFetch<{ total: number; active: number; items: QrItem[] }>(`/api/qr-codes?${params.toString()}`);
      setItems(data.items);
      setTotal(data.total);
      setActiveCount(data.active);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load QR library.', 'error');
    } finally {
      setLibraryLoading(false);
    }
  }, [page, pageSize, search, typeFilter, statusFilter, visibilityFilter, approvalFilter, toast]);

  React.useEffect(() => { void loadLibrary(page); }, [page, typeFilter, statusFilter, visibilityFilter, approvalFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  // debounce preview
  React.useEffect(() => {
    const timer = window.setTimeout(async () => {
      setPreviewLoading(true);
      setPreviewError('');
      try {
        const body: Record<string, unknown> = {
          title: form.title || 'Preview',
          type: form.type,
          category: form.category,
          description: form.description,
          destinationUrl: form.destinationUrl,
          whatsappPhone: form.whatsappPhone,
          whatsappMessage: form.whatsappMessage,
          vcard: form.type === 'VCARD' ? {
            firstName: form.vcardFirst,
            lastName: form.vcardLast,
            phone: form.vcardPhone,
            email: form.vcardEmail,
            organization: form.vcardOrg,
            website: form.vcardWebsite,
          } : undefined,
          foregroundColor: form.foregroundColor,
          backgroundColor: form.backgroundColor,
          errorCorrectionLevel: form.errorCorrectionLevel,
          size: form.size,
          logoEnabled: form.logoEnabled,
          isTracked: form.isTracked,
          isShared: form.isShared,
          variantBUrl: form.variantBUrl || null,
          variantBWeight: Number(form.variantBWeight) || 0,
          language: form.language || 'en',
        };
        const res = await fetch('/api/qr-codes/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          setPreviewError(data?.error || 'Preview failed.');
          setPreviewUrl(null);
          return;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        setPreviewUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return url; });
      } catch {
        setPreviewError('Preview failed.');
      } finally {
        setPreviewLoading(false);
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [form]);

  async function save() {
    if (!form.title.trim()) {
      toast('Enter a QR title.', 'error');
      return;
    }
    setBusy(true);
    try {
      const body = {
        title: form.title,
        type: form.type,
        category: form.category,
        description: form.description,
        destinationUrl: form.destinationUrl,
        whatsappPhone: form.whatsappPhone,
        whatsappMessage: form.whatsappMessage,
        vcard: form.type === 'VCARD' ? {
          firstName: form.vcardFirst,
          lastName: form.vcardLast,
          phone: form.vcardPhone,
          email: form.vcardEmail,
          organization: form.vcardOrg,
          website: form.vcardWebsite,
        } : undefined,
        foregroundColor: form.foregroundColor,
        backgroundColor: form.backgroundColor,
        errorCorrectionLevel: form.errorCorrectionLevel,
        size: form.size,
        logoEnabled: form.logoEnabled,
        isTracked: form.isTracked,
        isShared: form.isShared,
        variantBUrl: form.variantBUrl || null,
        variantBWeight: Number(form.variantBWeight) || 0,
        language: form.language || 'en',
      };
      if (editingId) {
        await apiFetch(`/api/qr-codes/${editingId}`, { method: 'PATCH', json: body });
        toast('QR code updated.', 'success');
      } else {
        await apiFetch('/api/qr-codes', { method: 'POST', json: body });
        toast('QR code saved.', 'success');
      }
      setEditingId(null);
      setForm(emptyForm(company));
      setStep(1);
      await loadLibrary(1);
      setPage(1);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save QR code.', 'error');
    } finally {
      setBusy(false);
    }
  }

  function editItem(item: QrItem) {
    const source = item.destinationUrl ?? item.payload;
    let whatsappPhone = '';
    let whatsappMessage = '';
    let vcardFirst = '';
    let vcardLast = '';
    let vcardPhone = '';
    let vcardEmail = '';
    let vcardOrg = '';
    let vcardWebsite = '';
    if (item.type === 'WHATSAPP') {
      try {
        const url = new URL(source);
        whatsappPhone = (url.pathname.split('/').filter(Boolean).pop() || '').replace(/[^\d]/g, '');
        whatsappMessage = url.searchParams.get('text') || '';
      } catch {
        // Keep the form empty if the stored payload cannot be parsed.
      }
    } else if (item.type === 'VCARD') {
      const lines = source.split(/\r?\n/);
      const get = (prefix: string) => lines.find((line) => line.startsWith(prefix))?.slice(prefix.length) || '';
      const nameParts = get('FN:').split(' ');
      const nameFields = get('N:').split(';');
      vcardFirst = nameParts[0] || nameFields[1] || '';
      vcardLast = nameParts.slice(1).join(' ') || nameFields[0] || '';
      vcardPhone = get('TEL:');
      vcardEmail = get('EMAIL:');
      vcardOrg = get('ORG:');
      vcardWebsite = get('URL:');
    }
    setEditingId(item.id);
    setForm({
      ...emptyForm(company),
      title: item.title,
      type: item.type,
      category: item.category ?? '',
      description: item.description ?? '',
      destinationUrl: source,
      whatsappPhone,
      whatsappMessage,
      vcardFirst,
      vcardLast,
      vcardPhone,
      vcardEmail,
      vcardOrg,
      vcardWebsite,
      foregroundColor: item.foregroundColor,
      backgroundColor: item.backgroundColor,
      errorCorrectionLevel: item.errorCorrectionLevel as 'L' | 'M' | 'Q' | 'H',
      size: item.size,
      logoEnabled: item.logoEnabled,
      isTracked: item.isTracked,
      isShared: item.isShared ?? false,
      variantBUrl: item.variantBUrl ?? '',
      variantBWeight: item.variantBWeight ?? 0,
      language: item.language ?? 'en',
    });
    setStep(1);
  }

  async function duplicateItem(id: string) {
    setBusy(true);
    try {
      await apiFetch(`/api/qr-codes/${id}/duplicate`, { method: 'POST' });
      toast('QR code duplicated.', 'success');
      await loadLibrary(page);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not duplicate.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function archiveItem(id: string) {
    setBusy(true);
    try {
      await apiFetch(`/api/qr-codes/${id}`, { method: 'DELETE' });
      toast('QR code archived.', 'success');
      await loadLibrary(page);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not archive.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function downloadItem(id: string, format: 'png' | 'svg' | 'pdf') {
    try {
      await downloadFrom(`/api/qr-codes/${id}/download?format=${format}`, {}, `qr-code.${format}`);
      toast(`Downloaded ${format.toUpperCase()}.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Download failed.', 'error');
    }
  }

  async function uploadBrandLogo(file: File) {
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await fetch('/api/qr/logo', { method: 'POST', body: form, credentials: 'same-origin' });
      if (!res.ok) throw new Error((await res.json()).error || 'Upload failed.');
      const data = await res.json();
      setBrandLogoUrl(data.url);
      toast('Brand logo uploaded.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    }
  }

  async function removeBrandLogo() {
    try {
      await fetch('/api/qr/logo', { method: 'DELETE', credentials: 'same-origin' });
      setBrandLogoUrl(null);
      toast('Brand logo removed.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Remove failed.', 'error');
    }
  }

  async function approveItem(id: string) {
    try {
      await apiFetch(`/api/qr-codes/${id}`, { method: 'PATCH', json: { approvalStatus: 'APPROVED' } });
      toast('QR code approved.', 'success');
      await loadLibrary(page);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not approve QR code.', 'error');
    }
  }

  async function openAnalytics(id: string) {
    setAnalyticsId(id);
    setAnalyticsData(null);
    try {
      const data = await apiFetch<{ total: number; days: { date: string; count: number }[]; sources: { name: string; count: number }[]; devices: { name: string; count: number }[]; variants: { name: string; count: number }[] }>(`/api/qr-codes/${id}/analytics`);
      setAnalyticsData(data);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load analytics.', 'error');
      setAnalyticsId(null);
    }
  }

  async function printSheet() {
    const ids = Object.keys(selected).filter((k) => selected[k]);
    if (ids.length === 0) { toast('Select at least one QR code.', 'warning'); return; }
    try {
      await downloadFrom('/api/qr-codes/sheet', { method: 'POST', json: { ids } }, 'zivbelle-qr-sheet.pdf');
      toast('Downloaded QR sheet.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Print failed.', 'error');
    }
  }

  const typeCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of items) counts[item.type] = (counts[item.type] || 0) + 1;
    return counts;
  }, [items]);

  return (
    <div>
      <PageHeader title="QR Code Studio" description="Create, save, download and print branded QR codes for marketing and customer engagement." />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card><CardContent className="p-4"><p className="text-xs uppercase text-neutral-500">Total QR codes</p><p className="text-2xl font-bold">{total}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs uppercase text-neutral-500">Active</p><p className="text-2xl font-bold">{activeCount}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs uppercase text-neutral-500">Types used</p><p className="text-2xl font-bold">{Object.keys(typeCounts).length}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs uppercase text-neutral-500">Selected</p><p className="text-2xl font-bold">{Object.values(selected).filter(Boolean).length}</p></CardContent></Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Left: three-step form */}
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><QrCode className="h-4 w-4" /> {editingId ? 'Edit QR code' : 'Create QR code'}</CardTitle>
            <CardDescription>Complete the three steps. The preview on the right updates as you type.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="QR creation steps">
              {['Details', 'Design', 'Share and save'].map((label, index) => {
                const number = index + 1;
                const active = step === number;
                return (
                  <button
                    key={label}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-current={active ? 'step' : undefined}
                    onClick={() => setStep(number)}
                    className={cn(
                      'rounded-lg border px-2 py-2 text-center text-xs font-semibold transition-colors sm:text-sm',
                      active ? 'border-ink bg-ink text-white' : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400',
                    )}
                  >
                    <span className="block text-[10px] uppercase tracking-wide opacity-70">Step {number}</span>
                    <span className="block">{label}</span>
                  </button>
                );
              })}
            </div>

            {step === 1 ? (
              <div className="space-y-3">
            <Field label="QR title" htmlFor="qr-title"><Input id="qr-title" value={form.title} onChange={(e) => setField('title', e.target.value)} placeholder="Instagram profile" /></Field>
            <Field label="QR type" htmlFor="qr-type">
              <Select id="qr-type" value={form.type} onChange={(e) => {
                const nextType = e.target.value;
                setForm((prev) => {
                  const next = { ...prev, type: nextType };
                  const companyUrl = nextType === 'INSTAGRAM' ? company?.instagramUrl
                    : nextType === 'FACEBOOK' ? company?.facebookUrl
                    : nextType === 'YOUTUBE' ? company?.youtubeUrl
                    : '';
                  if (companyUrl && !next.destinationUrl) next.destinationUrl = companyUrl;
                  if (nextType === 'WHATSAPP') {
                    if (!next.whatsappPhone) next.whatsappPhone = company?.whatsappPhone ?? '';
                    if (!next.whatsappMessage) next.whatsappMessage = company?.whatsappMessage ?? DEFAULT_WHATSAPP_MESSAGE;
                  }
                  return next;
                });
              }}>
                {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </Select>
            </Field>
            <Field label="Category" htmlFor="qr-category"><Input id="qr-category" value={form.category} onChange={(e) => setField('category', e.target.value)} placeholder="Marketing" /></Field>

            {form.type === 'WHATSAPP' ? (
              <>
                <Field label="WhatsApp phone (international)" htmlFor="qr-phone"><Input id="qr-phone" value={form.whatsappPhone} onChange={(e) => setField('whatsappPhone', e.target.value)} placeholder="919876543210" /></Field>
                <Field label="Prefilled message" htmlFor="qr-msg"><Input id="qr-msg" value={form.whatsappMessage} onChange={(e) => setField('whatsappMessage', e.target.value)} /></Field>
              </>
            ) : form.type === 'VCARD' ? (
              <>
                <Field label="First name" htmlFor="qr-fn"><Input id="qr-fn" value={form.vcardFirst} onChange={(e) => setField('vcardFirst', e.target.value)} /></Field>
                <Field label="Last name" htmlFor="qr-ln"><Input id="qr-ln" value={form.vcardLast} onChange={(e) => setField('vcardLast', e.target.value)} /></Field>
                <Field label="Phone" htmlFor="qr-vphone"><Input id="qr-vphone" value={form.vcardPhone} onChange={(e) => setField('vcardPhone', e.target.value)} /></Field>
                <Field label="Email" htmlFor="qr-vemail"><Input id="qr-vemail" value={form.vcardEmail} onChange={(e) => setField('vcardEmail', e.target.value)} /></Field>
                <Field label="Organisation" htmlFor="qr-vorg"><Input id="qr-vorg" value={form.vcardOrg} onChange={(e) => setField('vcardOrg', e.target.value)} /></Field>
                <Field label="Website" htmlFor="qr-vweb"><Input id="qr-vweb" value={form.vcardWebsite} onChange={(e) => setField('vcardWebsite', e.target.value)} /></Field>
              </>
            ) : (
              <Field label="Destination URL" htmlFor="qr-url"><Input id="qr-url" value={form.destinationUrl} onChange={(e) => setField('destinationUrl', e.target.value)} placeholder="https://..." /></Field>
            )}

            <Field label="Description" htmlFor="qr-desc"><Input id="qr-desc" value={form.description} onChange={(e) => setField('description', e.target.value)} /></Field>
              </div>
            ) : null}

            {step === 2 ? (
              <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Foreground" htmlFor="qr-fg"><Input id="qr-fg" type="color" value={form.foregroundColor} onChange={(e) => setField('foregroundColor', e.target.value)} className="h-10" /></Field>
              <Field label="Background" htmlFor="qr-bg"><Input id="qr-bg" type="color" value={form.backgroundColor} onChange={(e) => setField('backgroundColor', e.target.value)} className="h-10" /></Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Error correction" htmlFor="qr-ec">
                <Select id="qr-ec" value={form.errorCorrectionLevel} onChange={(e) => setField('errorCorrectionLevel', e.target.value)}>
                  <option value="L">L</option><option value="M">M</option><option value="Q">Q</option><option value="H">H</option>
                </Select>
              </Field>
              <Field label="Size (px)" htmlFor="qr-size">
                <Select id="qr-size" value={form.size} onChange={(e) => setField('size', Number(e.target.value))}>
                  <option value={256}>256</option><option value={512}>512</option><option value={1024}>1024</option>
                </Select>
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.logoEnabled} onChange={(e) => setField('logoEnabled', e.target.checked)} /> Include Zivbelle logo</label>
            <div className="space-y-2 rounded-lg border border-neutral-200 p-2">
              <p className="text-xs font-medium text-neutral-600">Brand logo (used when enabled)</p>
              {brandLogoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={brandLogoUrl} alt="Brand logo" className="h-12 w-12 rounded border border-neutral-200 object-contain" />
              ) : (
                <p className="text-xs text-neutral-500">No logo uploaded. Upload a PNG/JPEG/WebP/GIF up to 2 MB.</p>
              )}
              <div className="flex gap-2">
                <label className="cursor-pointer rounded-md border border-neutral-200 px-2 py-1 text-xs hover:bg-neutral-50">
                  Upload logo
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadBrandLogo(f); e.target.value = ''; }} />
                </label>
                {brandLogoUrl ? <Button size="sm" variant="ghost" onClick={() => void removeBrandLogo()}>Remove</Button> : null}
              </div>
            </div>
              </div>
            ) : null}

            {step === 3 ? (
              <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isTracked} onChange={(e) => setField('isTracked', e.target.checked)} /> Track link visits</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!form.isShared} onChange={(e) => setField('isShared', e.target.checked)} /> Share with team</label>
            <div className="space-y-1">
              <label className="text-xs font-medium">A/B variant B URL (optional)</label>
              <Input value={form.variantBUrl ?? ''} onChange={(e) => setField('variantBUrl', e.target.value)} placeholder="https://example.com/b" />
              <label className="text-xs font-medium">Variant B weight (0-100)</label>
              <Input type="number" min={0} max={100} value={form.variantBWeight ?? 0} onChange={(e) => setField('variantBWeight', Number(e.target.value))} />
              <label className="text-xs font-medium">Language</label>
              <Select value={form.language ?? 'en'} onChange={(e) => setField('language', e.target.value)}>
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="es">Spanish</option>
                <option value="fr">French</option>
              </Select>
            </div>

              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button type="button" variant="secondary" disabled={step === 1} onClick={previousStep}>Back</Button>
              <div className="flex flex-wrap gap-2">
                {step < 3 ? (
                  <Button type="button" onClick={nextStep}>Next</Button>
                ) : (
                  <Button loading={busy} onClick={save}><Save /> {editingId ? 'Update' : 'Save QR'}</Button>
                )}
                {editingId ? (
                  <Button type="button" variant="secondary" onClick={() => { setEditingId(null); setForm(emptyForm(company)); setStep(1); }}>Cancel</Button>
                ) : null}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Center: live preview */}
        <Card className="h-fit lg:sticky lg:top-20">
          <CardHeader>
            <CardTitle>Live preview</CardTitle>
            <CardDescription>Preview before saving.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-3">
            {previewError ? <Alert variant="error">{previewError}</Alert> : null}
            {previewLoading ? (
              <div className="flex h-64 w-64 items-center justify-center rounded-xl border border-dashed border-neutral-300 bg-neutral-50" role="status" aria-live="polite" aria-label="Updating preview">
                <span className="h-6 w-6 animate-spin rounded-full border-2 border-neutral-300 border-t-ink" />
              </div>
            ) : previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={previewUrl} alt="QR preview" className="h-64 w-64 rounded-xl border border-neutral-200 bg-white object-contain" />
            ) : (
              <div className="flex h-64 w-64 items-center justify-center rounded-xl border border-dashed border-neutral-300 bg-neutral-50 text-sm text-neutral-500">Preview loading…</div>
            )}
            <p className="text-xs text-neutral-500">High error correction is used automatically when a logo is included.</p>
          </CardContent>
        </Card>

      </div>

      {/* Saved QR library */}
      <Card className="mt-5 h-fit">
          <CardHeader>
            <CardTitle>Saved QR library</CardTitle>
            <CardDescription>{total} total · {activeCount} active</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                <Input aria-label="Search saved QR codes" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" className="pl-9" />
              </div>
              <Button size="sm" variant="secondary" onClick={() => { setPage(1); void loadLibrary(1); }}>Go</Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Select aria-label="Filter by type" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}>
                <option value="all">All types</option>
                {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </Select>
              <Select aria-label="Filter by status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
                <option value="all">All status</option>
                <option value="active">Active</option>
                <option value="archived">Archived</option>
              </Select>
            </div>
            <Select aria-label="Filter by visibility" value={visibilityFilter} onChange={(e) => { setVisibilityFilter(e.target.value); setPage(1); }}>
              <option value="all">All visibility</option>
              <option value="mine">My codes</option>
              <option value="shared">Shared</option>
            </Select>
            <Select aria-label="Filter by approval" value={approvalFilter} onChange={(e) => { setApprovalFilter(e.target.value); setPage(1); }}>
              <option value="all">All approval</option>
              <option value="PENDING">Pending</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
            </Select>

            <div className="max-h-[420px] space-y-2 overflow-auto" aria-busy={libraryLoading}>
              {libraryLoading && items.length === 0 ? (
                <div className="space-y-2" role="status" aria-live="polite" aria-label="Loading saved QR codes">
                  {[0, 1, 2].map((key) => (
                    <div key={key} className="h-24 animate-pulse rounded-xl border border-neutral-200 bg-neutral-50" />
                  ))}
                </div>
              ) : items.length === 0 ? (
                <EmptyState
                  icon={QrCode}
                  title={hasLibraryFilters ? 'No QR codes match these filters' : 'No QR codes saved'}
                  description={hasLibraryFilters ? 'Change or clear the filters to see more QR codes.' : 'Use the form to create your first QR code.'}
                  action={hasLibraryFilters ? undefined : (
                    <Button size="sm" variant="secondary" onClick={() => { setStep(1); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Start a new QR code</Button>
                  )}
                />
              ) : items.map((item) => (
                <div key={item.id} className="rounded-xl border border-neutral-200 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">{item.title}</p>
                      <p className="text-xs text-neutral-500">{item.type.replace(/_/g, ' ')}{item.category ? ` · ${item.category}` : ''}</p>
                    </div>
                    <Badge variant={item.isActive ? 'success' : 'neutral'}>{item.isActive ? 'Active' : 'Archived'}</Badge>
                    {item.isShared ? <Badge variant="neutral">Shared</Badge> : null}
                    {item.approvalStatus && item.approvalStatus !== 'APPROVED' ? <Badge variant="warning">{item.approvalStatus}</Badge> : null}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={!!selected[item.id]} onChange={(e) => setSelected((s) => ({ ...s, [item.id]: e.target.checked }))} /> select</label>
                    <Button size="sm" variant="secondary" onClick={() => editItem(item)}>Edit</Button>
                    <Button size="sm" variant="secondary" aria-label="Duplicate QR code" onClick={() => duplicateItem(item.id)}><Copy /></Button>
                    <Button size="sm" variant="secondary" onClick={() => downloadItem(item.id, 'png')}><Download /> PNG</Button>
                    <Button size="sm" variant="secondary" onClick={() => downloadItem(item.id, 'svg')}><Download /> SVG</Button>
                    <Button size="sm" variant="secondary" onClick={() => downloadItem(item.id, 'pdf')}><FileDown /> PDF</Button>
                    <Button size="sm" variant="secondary" onClick={() => setPlacementId(item.id)}>Preview</Button>
                    {item.approvalStatus === 'PENDING' ? <Button size="sm" variant="secondary" onClick={() => void approveItem(item.id)}>Approve</Button> : null}
                    {item.isTracked ? <Button size="sm" variant="secondary" onClick={() => void openAnalytics(item.id)}>Stats ({item.clickCount})</Button> : null}
                    {item.isActive ? <Button size="sm" variant="ghost" aria-label="Archive QR code" onClick={() => archiveItem(item.id)}><Trash2 /></Button> : null}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={printSheet}><Printer /> Print selected sheet</Button>
            </div>
            <div className="flex items-center justify-between text-xs text-neutral-500">
              <span>Page {page} of {Math.max(1, Math.ceil(total / pageSize))}</span>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Prev</Button>
                <Button size="sm" variant="secondary" disabled={page >= Math.max(1, Math.ceil(total / pageSize))} onClick={() => setPage((p) => p + 1)}>Next</Button>
              </div>
            </div>
          </CardContent>
        </Card>
    <Dialog open={!!placementId} onClose={() => setPlacementId(null)} title="Print placement preview" description="See how the QR looks in common print sizes.">
      <div className="space-y-3">
        <Select value={placementTemplate} onChange={(e) => setPlacementTemplate(e.target.value as 'label' | 'card' | 'flyer' | 'poster')}>
          <option value="label">Small label (40 x 20 mm)</option>
          <option value="card">Business card (85 x 55 mm)</option>
          <option value="flyer">A6 flyer (105 x 148 mm)</option>
          <option value="poster">A4 poster (210 x 297 mm)</option>
          <option value="product-tag">Product tag (60 x 30 mm)</option>
          <option value="shelf-label">Shelf label (80 x 40 mm)</option>
        </Select>
        <div className="flex items-center justify-center rounded-xl border border-neutral-200 bg-neutral-50 p-4">
          {placementId ? (
            placementTemplate === 'product-tag' || placementTemplate === 'shelf-label' ? (
              <div className="flex items-center gap-3 rounded-md border border-neutral-300 bg-white p-2 shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/qr-codes/${placementId}/download?format=png`} alt="QR placement preview" className="h-16 w-16" />
                <div className="text-left text-xs">
                  <p className="font-semibold">Product name</p>
                  <p className="text-neutral-500">SKU-0001</p>
                  <p className="text-neutral-400">Scan for details</p>
                </div>
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/qr-codes/${placementId}/download?format=png`}
                alt="QR placement preview"
                className={
                  placementTemplate === 'label' ? 'h-16 w-16' :
                  placementTemplate === 'card' ? 'h-24 w-24' :
                  placementTemplate === 'flyer' ? 'h-40 w-40' :
                  'h-64 w-64'
                }
              />
            )
          ) : null}
        </div>
        <p className="text-xs text-neutral-500">Use the printed sheet for multi-QR layouts.</p>
      </div>
    </Dialog>
    <Dialog open={!!analyticsId} onClose={() => setAnalyticsId(null)} title="QR scan analytics" description="Tracked visits over the last 14 days.">
      {analyticsData ? (
        <div className="space-y-3">
          <p className="text-sm"><span className="font-semibold">Total scans:</span> {analyticsData.total}</p>
          <div className="space-y-1">
            {analyticsData.days.map((d) => (
              <div key={d.date} className="flex items-center justify-between text-xs">
                <span>{d.date}</span>
                <span className="font-mono">{d.count}</span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 pt-2">
            <div>
              <p className="text-xs font-semibold">Sources</p>
              {analyticsData.sources.length === 0 ? <p className="text-xs text-neutral-500">No data</p> : analyticsData.sources.map((s) => <div key={s.name} className="flex justify-between text-xs"><span>{s.name}</span><span className="font-mono">{s.count}</span></div>)}
            </div>
            <div>
              <p className="text-xs font-semibold">Devices</p>
              {analyticsData.devices.length === 0 ? <p className="text-xs text-neutral-500">No data</p> : analyticsData.devices.map((d) => <div key={d.name} className="flex justify-between text-xs"><span>{d.name}</span><span className="font-mono">{d.count}</span></div>)}
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold">A/B variants</p>
            {analyticsData.variants.length === 0 ? <p className="text-xs text-neutral-500">No data</p> : analyticsData.variants.map((v) => <div key={v.name} className="flex justify-between text-xs"><span>Variant {v.name}</span><span className="font-mono">{v.count}</span></div>)}
          </div>
        </div>
      ) : (
        <p className="text-sm text-neutral-500">Loading…</p>
      )}
    </Dialog>
    </div>
  );
}
