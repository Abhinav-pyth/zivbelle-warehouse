'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import type { SkuSettings } from '@/lib/sku';
import type { CompanyInfo, InitialData } from './settings-types';

export function SkuCompanyTab({ initial }: { initial: InitialData }) {
  const router = useRouter();
  const { toast } = useToast();
  const [sku, setSku] = React.useState<SkuSettings>(initial.skuRules);
  const [company, setCompany] = React.useState<CompanyInfo>(initial.companyInfo);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const sampleParts = [sku.prefix, sku.categoryCodes[initial.categories[0]?.name ?? 'Flats'] ?? 'FL', '101', sku.colourCodes[initial.colours[0]?.name ?? 'Black'] ?? 'BLK', '5'.padStart(sku.sizePad, '0')];
  const sample = sampleParts.join(sku.separator || '-');

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/settings', { method: 'PUT', json: { skuRules: sku, companyInfo: company } });
      toast(res.message, 'success'); router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save settings.'); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={save} className="space-y-5">
      {error ? <Alert variant="error">{error}</Alert> : null}
      <Card>
        <CardHeader><CardTitle>Automatic SKU generator</CardTitle><CardDescription>Default structure: {'PREFIX{CATEGORY}{DESIGN}{COLOUR}{SIZE}.'} Existing SKUs are never changed when rules change; new SKUs use the saved rules.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Prefix" htmlFor="sku-prefix"><Input id="sku-prefix" required maxLength={6} value={sku.prefix} onChange={(e) => setSku({ ...sku, prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} className="font-mono uppercase" /></Field>
            <Field label="Separator" htmlFor="sku-sep"><Select id="sku-sep" value={sku.separator} onChange={(e) => setSku({ ...sku, separator: e.target.value })}><option value="-">Dash ( - )</option><option value="_">Underscore ( _ )</option><option value=".">Dot ( . )</option></Select></Field>
            <Field label="Size digits" htmlFor="sku-pad" hint="The EU size is used in the SKU, for example size 38 becomes 38 and size 5 becomes 05 with 2 digits."><Input id="sku-pad" type="number" min={1} max={4} required value={sku.sizePad} onChange={(e) => setSku({ ...sku, sizePad: Math.min(4, Math.max(1, Number(e.target.value) || 2)) })} /></Field>
            <div><p className="field-label">Example SKU</p><div className="flex h-10 items-center rounded-lg border border-neutral-200 bg-neutral-50 px-3 font-mono text-xs font-bold">{sample}</div></div>
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <div>
              <p className="field-label">Category codes</p>
              <div className="overflow-hidden rounded-xl border border-neutral-200">
                <table className="data-table"><thead><tr><th>Category</th><th>Code</th></tr></thead><tbody>{initial.categories.map((c) => <tr key={c.id}><td>{c.name}</td><td><Input value={sku.categoryCodes[c.name] ?? c.code} maxLength={8} onChange={(e) => setSku({ ...sku, categoryCodes: { ...sku.categoryCodes, [c.name]: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') } })} className="h-8 w-[100px] font-mono text-xs uppercase" aria-label={`Category code for ${c.name}`} /></td></tr>)}</tbody></table>
              </div>
            </div>
            <div>
              <p className="field-label">Colour codes</p>
              <div className="max-h-[292px] overflow-y-auto rounded-xl border border-neutral-200">
                <table className="data-table"><thead className="sticky top-0"><tr><th>Colour</th><th>Code</th></tr></thead><tbody>{initial.colours.map((c) => <tr key={c.id}><td>{c.name}</td><td><Input value={sku.colourCodes[c.name] ?? c.code} maxLength={8} onChange={(e) => setSku({ ...sku, colourCodes: { ...sku.colourCodes, [c.name]: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') } })} className="h-8 w-[100px] font-mono text-xs uppercase" aria-label={`Colour code for ${c.name}`} /></td></tr>)}</tbody></table>
              </div>
            </div>
          </div>
          <p className="text-xs text-neutral-500">Codes can use 1 to 8 letters or digits. Design code is uppercased and cleaned of spaces. Size uses the number in the size label, padded to the selected digits.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Company details</CardTitle><CardDescription>Shown on printable reports and used as the sender name on generated courier labels.</CardDescription></CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Registered company name" htmlFor="co-name"><Input id="co-name" required value={company.name} onChange={(e) => setCompany({ ...company, name: e.target.value })} /></Field>
            <Field label="GSTIN" htmlFor="co-gstin"><Input id="co-gstin" value={company.gstin} onChange={(e) => setCompany({ ...company, gstin: e.target.value.toUpperCase() })} className="font-mono" /></Field>
            <Field label="Regd. address" htmlFor="co-address" className="sm:col-span-2"><Textarea id="co-address" rows={2} value={company.address} onChange={(e) => setCompany({ ...company, address: e.target.value })} /></Field>
            <Field label="Phone" htmlFor="co-phone"><Input id="co-phone" value={company.phone} onChange={(e) => setCompany({ ...company, phone: e.target.value })} /></Field>
            <Field label="Email" htmlFor="co-email"><Input id="co-email" type="email" value={company.email} onChange={(e) => setCompany({ ...company, email: e.target.value })} /></Field>
            <Field label="Instagram URL" htmlFor="co-instagram"><Input id="co-instagram" value={company.instagramUrl ?? ''} onChange={(e) => setCompany({ ...company, instagramUrl: e.target.value })} placeholder="https://instagram.com/..." /></Field>
            <Field label="Facebook URL" htmlFor="co-facebook"><Input id="co-facebook" value={company.facebookUrl ?? ''} onChange={(e) => setCompany({ ...company, facebookUrl: e.target.value })} placeholder="https://facebook.com/..." /></Field>
            <Field label="YouTube URL" htmlFor="co-youtube"><Input id="co-youtube" value={company.youtubeUrl ?? ''} onChange={(e) => setCompany({ ...company, youtubeUrl: e.target.value })} placeholder="https://youtube.com/..." /></Field>
            <Field label="WhatsApp phone (international)" htmlFor="co-whatsapp-phone"><Input id="co-whatsapp-phone" value={company.whatsappPhone ?? ''} onChange={(e) => setCompany({ ...company, whatsappPhone: e.target.value })} placeholder="919876543210" /></Field>
            <Field label="WhatsApp prefilled message" htmlFor="co-whatsapp-message" className="sm:col-span-2"><Input id="co-whatsapp-message" value={company.whatsappMessage ?? ''} onChange={(e) => setCompany({ ...company, whatsappMessage: e.target.value })} /></Field>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end"><Button type="submit" loading={busy}><Save /> Save settings</Button></div>
    </form>
  );
}
