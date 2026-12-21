'use client';

import * as React from 'react';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useTheme } from '@/components/theme-provider';
import { THEMES } from '@/lib/themes';
import { cn } from '@/lib/utils';

export function AppearanceTab() {
  const { theme, setTheme } = useTheme();
  const [pulse, setPulse] = React.useState(0);

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Color theme</CardTitle>
          <CardDescription>Pick a theme for this browser. The app saves your choice on this device only and keeps it after you reload or sign in again.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {THEMES.map((item) => {
              const active = theme === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTheme(item.key)}
                  aria-pressed={active}
                  className={cn(
                    'overflow-hidden rounded-xl border text-left transition-all hover:-translate-y-0.5 hover:shadow-card',
                    active ? 'border-ink ring-2 ring-ink/15' : 'border-neutral-200 hover:border-neutral-400',
                  )}
                >
                  <div className="flex h-20">
                    <div className="w-12 shrink-0" style={{ backgroundColor: item.accent }} />
                    <div className="flex flex-1 flex-col justify-center gap-1.5 px-3" style={{ backgroundColor: item.paper }}>
                      <span className="h-2 w-2/3 rounded-full" style={{ backgroundColor: item.accent }} />
                      <span className="h-1.5 w-full rounded-full bg-black/10" />
                      <span className="h-1.5 w-4/5 rounded-full bg-black/10" />
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-neutral-200 px-3 py-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">{item.name}</p>
                      <p className="text-xs text-neutral-500">{item.mode === 'dark' ? 'Dark theme' : 'Light theme'}</p>
                    </div>
                    {active ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink text-white">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Motion</CardTitle>
          <CardDescription>Small animations play when pages, cards, buttons and the side menu change. If your device asks for less motion, the app turns these animations off.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={() => setPulse((n) => n + 1)}>Press to preview</Button>
          <div key={pulse} className="animate-fade-up rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-600">
            Cards fade in like this.
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
