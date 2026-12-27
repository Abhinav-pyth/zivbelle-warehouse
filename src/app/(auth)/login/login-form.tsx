'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Alert } from '@/components/ui/feedback';
import { apiFetch } from '@/lib/client';

export function LoginForm({ landingPath = '/dashboard' }: { landingPath?: string }) {
  const router = useRouter();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [show, setShow] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [challengeToken, setChallengeToken] = React.useState('');
  const [code, setCode] = React.useState('');
  const [useRecovery, setUseRecovery] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (!challengeToken) {
        const res = await apiFetch<{ requiresTwoFactor?: boolean; challengeToken?: string }>('/api/auth/login', { method: 'POST', json: { email, password } });
        if (res?.requiresTwoFactor && res.challengeToken) {
          setChallengeToken(res.challengeToken);
          setLoading(false);
          return;
        }
        router.replace(landingPath);
        router.refresh();
      } else {
        await apiFetch('/api/auth/2fa/verify-login', {
          method: 'POST',
          json: useRecovery ? { challengeToken, recoveryCode: code } : { challengeToken, code },
        });
        router.replace(landingPath);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {error ? <Alert variant="error">{error}</Alert> : null}
      <Field label="Email address" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@zivbelle.in" />
      </Field>
      <Field label="Password" htmlFor="password">
        <div className="relative">
          <Input id="password" name="password" type={show ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your password" className="pr-11" />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-2 text-neutral-500 hover:bg-neutral-100 hover:text-ink" aria-label={show ? 'Hide password' : 'Show password'}>
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </Field>
      {challengeToken ? (
        <>
          <Field label={useRecovery ? 'Recovery code' : 'Verification code'} htmlFor="totp-code">
            <Input id="totp-code" name="code" type="text" autoComplete="one-time-code" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder={useRecovery ? 'XXXX-XXXX-XXXX' : '6-digit code'} />
          </Field>
          <button type="button" onClick={() => { setUseRecovery((v) => !v); setCode(''); }} className="text-xs text-neutral-500 underline">
            {useRecovery ? 'Use authenticator code instead' : 'Use a recovery code instead'}
          </button>
        </>
      ) : null}
      <Button type="submit" size="lg" className="w-full" loading={loading}>
        {!loading ? <LogIn /> : null}
        {challengeToken ? 'Verify' : 'Sign in'}
      </Button>
    </form>
  );
}
