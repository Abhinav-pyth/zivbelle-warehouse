'use client';

import * as React from 'react';
import Image from 'next/image';
import { ShieldCheck, KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Alert } from '@/components/ui/feedback';
import { apiFetch } from '@/lib/client';

interface Status { enabled: boolean; verifiedAt: string | null; recoveryCodesRemaining: number }

export function SecurityClient() {
  const [status, setStatus] = React.useState<Status | null>(null);
  const [error, setError] = React.useState('');
  const [info, setInfo] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  const [setup, setSetup] = React.useState<{ secret: string; otpauthUrl: string; qrDataUrl: string } | null>(null);
  const [verifyCode, setVerifyCode] = React.useState('');
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[] | null>(null);

  const [password, setPassword] = React.useState('');
  const [disableCode, setDisableCode] = React.useState('');

  async function load() {
    setError('');
    try {
      const s = await apiFetch<Status>('/api/auth/2fa/status');
      setStatus(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load status.');
    }
  }
  React.useEffect(() => { load(); }, []);

  async function startSetup() {
    setError(''); setInfo(''); setLoading(true);
    try {
      const s = await apiFetch<{ secret: string; otpauthUrl: string; qrDataUrl: string }>('/api/auth/2fa/setup', { method: 'POST' });
      setSetup(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start setup.');
    } finally { setLoading(false); }
  }

  async function confirmSetup(e: React.FormEvent) {
    e.preventDefault();
    if (!setup) return;
    setError(''); setInfo(''); setLoading(true);
    try {
      const res = await apiFetch<{ recoveryCodes: string[] }>('/api/auth/2fa/verify-setup', { method: 'POST', json: { code: verifyCode } });
      setRecoveryCodes(res.recoveryCodes);
      setSetup(null);
      setVerifyCode('');
      setInfo('Two-factor authentication enabled. Save your recovery codes now.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Verification failed.');
    } finally { setLoading(false); }
  }

  async function disable(e: React.FormEvent) {
    e.preventDefault();
    setError(''); setInfo(''); setLoading(true);
    try {
      await apiFetch('/api/auth/2fa/disable', { method: 'POST', json: { password, code: disableCode || undefined } });
      setPassword(''); setDisableCode('');
      setInfo('Two-factor authentication disabled.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not disable.');
    } finally { setLoading(false); }
  }

  async function regenerate() {
    if (!password) { setError('Enter your password to regenerate recovery codes.'); return; }
    setError(''); setInfo(''); setLoading(true);
    try {
      const res = await apiFetch<{ recoveryCodes: string[] }>('/api/auth/2fa/recovery-codes', { method: 'POST', json: { password } });
      setRecoveryCodes(res.recoveryCodes);
      setInfo('New recovery codes generated. Old codes no longer work.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not regenerate.');
    } finally { setLoading(false); }
  }

  return (
    <div className="max-w-2xl space-y-6">
      {error ? <Alert variant="error">{error}</Alert> : null}
      {info ? <Alert variant="success">{info}</Alert> : null}

      <div className="rounded-xl border border-neutral-200 bg-white p-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-neutral-700" />
          <h2 className="text-base font-semibold text-ink">Status</h2>
        </div>
        {status ? (
          <p className="mt-2 text-sm text-neutral-600">
            {status.enabled ? `Enabled${status.verifiedAt ? ` on ${new Date(status.verifiedAt).toLocaleString()}` : ''}. ${status.recoveryCodesRemaining} recovery code(s) remaining.` : 'Not enabled.'}
          </p>
        ) : (
          <p className="mt-2 text-sm text-neutral-500">Loading…</p>
        )}
      </div>

      {!status?.enabled && !setup ? (
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="text-base font-semibold text-ink">Enable two-factor authentication</h2>
          <p className="mt-1 text-sm text-neutral-500">Use an authenticator app such as Google Authenticator or Authy.</p>
          <div className="mt-4">
            <Button onClick={startSetup} loading={loading}>Start setup</Button>
          </div>
        </div>
      ) : null}

      {setup ? (
        <div className="rounded-xl border border-neutral-200 bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-ink">Scan this QR code</h2>
          <Image src={setup.qrDataUrl} alt="TOTP QR code" width={192} height={192} unoptimized className="h-48 w-48 rounded border border-neutral-200" />
          <p className="text-xs text-neutral-500 break-all">Secret: {setup.secret}</p>
          <form onSubmit={confirmSetup} className="space-y-3">
            <Field label="Enter the 6-digit code from your app" htmlFor="verify-code">
              <Input id="verify-code" value={verifyCode} onChange={(e) => setVerifyCode(e.target.value)} required />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" loading={loading}>Verify and enable</Button>
              <Button type="button" variant="secondary" onClick={() => { setSetup(null); setVerifyCode(''); }}>Cancel</Button>
            </div>
          </form>
        </div>
      ) : null}

      {recoveryCodes ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 space-y-3">
          <h2 className="text-base font-semibold text-ink">Recovery codes</h2>
          <p className="text-sm text-neutral-700">Save these codes in a safe place. Each code can be used once.</p>
          <ul className="grid grid-cols-2 gap-2 font-mono text-sm">
            {recoveryCodes.map((c) => <li key={c} className="rounded bg-white px-2 py-1 border border-neutral-200">{c}</li>)}
          </ul>
          <Button variant="secondary" onClick={() => setRecoveryCodes(null)}>I have saved them</Button>
        </div>
      ) : null}

      {status?.enabled ? (
        <div className="rounded-xl border border-neutral-200 bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-ink">Disable two-factor authentication</h2>
          <form onSubmit={disable} className="space-y-3">
            <Field label="Current password" htmlFor="disable-password">
              <Input id="disable-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Field>
            <Field label="Authenticator code (or use recovery code below)" htmlFor="disable-code">
              <Input id="disable-code" value={disableCode} onChange={(e) => setDisableCode(e.target.value)} />
            </Field>
            <Button type="submit" variant="destructive" loading={loading}>Disable 2FA</Button>
          </form>

          <div className="border-t border-neutral-100 pt-4 space-y-3">
            <h3 className="text-sm font-semibold text-ink">Regenerate recovery codes</h3>
            <Field label="Current password" htmlFor="regen-password">
              <Input id="regen-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Button variant="secondary" onClick={regenerate} loading={loading}>
              <KeyRound className="h-4 w-4" /> Regenerate recovery codes
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
