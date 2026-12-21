'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import { Activity, Archive, Building2, Palette, Plug, SlidersHorizontal, Users } from 'lucide-react';
import { PageHeader } from '@/components/ui/feedback';
import type { AppConfig } from '@/lib/app-config';
import { cn } from '@/lib/utils';
import type { BackupNotice, InitialData, LastUpload, OnedriveStatus, Tab } from './settings-types';

const tabLoading = () => <div className="h-48 animate-pulse rounded-2xl border border-neutral-200 bg-white" />;

const UsersTab = dynamic(() => import('./users-tab').then((m) => m.UsersTab), { loading: tabLoading });
const AppearanceTab = dynamic(() => import('./appearance-tab').then((m) => m.AppearanceTab), { loading: tabLoading });
const AppConfigTab = dynamic(() => import('./app-config-tab').then((m) => m.AppConfigTab), { loading: tabLoading });
const SkuCompanyTab = dynamic(() => import('./sku-company-tab').then((m) => m.SkuCompanyTab), { loading: tabLoading });
const IntegrationsTab = dynamic(() => import('./integrations-tab').then((m) => m.IntegrationsTab), { loading: tabLoading });
const ActivityTab = dynamic(() => import('./activity-tab').then((m) => m.ActivityTab), { loading: tabLoading });
const BackupsTab = dynamic(() => import('./backups-tab').then((m) => m.BackupsTab), { loading: tabLoading });

export function SettingsClient({ currentUserId, initial, initialTab, notice, onedrive, lastUpload, appConfig }: { currentUserId: string; initial: InitialData; initialTab: Tab; notice: BackupNotice | null; onedrive: OnedriveStatus; lastUpload: LastUpload | null; appConfig: AppConfig }) {
  const [tab, setTab] = React.useState<Tab>(initialTab);
  const tabs: { key: Tab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'users', label: 'Users', icon: Users },
    { key: 'appearance', label: 'Appearance', icon: Palette },
    { key: 'config', label: 'App configuration', icon: SlidersHorizontal },
    { key: 'sku', label: 'SKU rules & company', icon: Building2 },
    { key: 'integrations', label: 'Integrations', icon: Plug },
    { key: 'activity', label: 'Recent activity', icon: Activity },
    { key: 'backups', label: 'Backup & restore', icon: Archive },
  ];
  return (
    <div>
      <PageHeader title="Users & Settings" description="Administrator area: staff accounts and roles, app branding, menu and options, company details, SKU rules, integrations and recent audit activity." />
      <div className="mb-4 flex flex-wrap gap-1.5">
        {tabs.map((t) => <button key={t.key} type="button" onClick={() => setTab(t.key)} className={cn('inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors', tab === t.key ? 'border-ink bg-ink text-white' : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400')}><t.icon className="h-4 w-4" /> {t.label}</button>)}
      </div>
      {tab === 'users' ? <UsersTab users={initial.users} currentUserId={currentUserId} /> : null}
      {tab === 'appearance' ? <AppearanceTab /> : null}
      {tab === 'config' ? <AppConfigTab initialConfig={appConfig} companyInfo={initial.companyInfo} /> : null}
      {tab === 'sku' ? <SkuCompanyTab initial={initial} /> : null}
      {tab === 'integrations' ? <IntegrationsTab initial={initial.integrations} website={initial.website} availableAdapters={initial.availableAdapters} flipkartRecent={initial.flipkartRecent} syncStatus={initial.syncStatus} /> : null}
      {tab === 'activity' ? <ActivityTab logs={initial.logs} /> : null}
      {tab === 'backups' ? <BackupsTab backups={initial.backups} onedrive={onedrive} notice={notice} lastUpload={lastUpload} defaultAutoUpload={appConfig.options.backupAutoUpload} /> : null}
    </div>
  );
}
