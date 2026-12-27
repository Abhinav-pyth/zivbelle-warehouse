'use client';

import * as React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

type ToastKind = 'success' | 'error' | 'info' | 'warning';
interface ToastAction { label: string; onClick: () => void }
interface ToastItem { id: number; message: string; kind: ToastKind; action?: ToastAction }

const ToastContext = React.createContext<{ toast: (message: string, kind?: ToastKind, options?: { action?: ToastAction }) => void } | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastItem[]>([]);
  const counter = React.useRef(0);
  const remove = React.useCallback((id: number) => setItems((prev) => prev.filter((t) => t.id !== id)), []);
  const toast = React.useCallback((message: string, kind: ToastKind = 'info', options?: { action?: ToastAction }) => {
    counter.current += 1;
    const id = counter.current;
    setItems((prev) => [...prev.slice(-3), { id, message, kind, action: options?.action }]);
    window.setTimeout(() => remove(id), kind === 'error' ? 7000 : 4500);
  }, [remove]);
  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[min(92vw,380px)] flex-col gap-2 print:hidden" aria-live="polite">
        {items.map((t) => {
          const Icon = { success: CheckCircle2, error: XCircle, info: Info, warning: AlertTriangle }[t.kind];
          const styles = {
            success: 'border-emerald-200 bg-white text-emerald-900',
            error: 'border-red-300 bg-white text-red-900',
            info: 'border-neutral-300 bg-white text-ink',
            warning: 'border-amber-300 bg-white text-amber-900',
          }[t.kind];
          return (
            <div key={t.id} className={cn('pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm font-medium shadow-lg animate-slide-in', styles)} role={t.kind === 'error' ? 'alert' : 'status'}>
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="flex-1 break-words">{t.message}</p>
              {t.action ? (
                <button type="button" onClick={() => { t.action?.onClick(); remove(t.id); }} className="shrink-0 rounded px-2 py-0.5 text-xs font-semibold text-ink underline underline-offset-2 hover:bg-neutral-100">
                  {t.action.label}
                </button>
              ) : null}
              <button type="button" onClick={() => remove(t.id)} aria-label="Dismiss notification" className="rounded p-0.5 opacity-60 hover:opacity-100">
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = React.useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
