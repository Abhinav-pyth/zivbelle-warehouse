import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { CONFIG_LIMITS, MENU_ITEMS, defaultAppConfig, mergeAppConfig } from '@/lib/app-config';
import { getAppConfig, resetAppConfig, saveAppConfig } from '@/lib/app-config-server';

const menuEntrySchema = z.object({
  label: z.string().trim().max(CONFIG_LIMITS.menuLabel).optional(),
  hidden: z.boolean().optional(),
  order: z.number().int().min(0).max(999).optional(),
});

const schema = z.object({
  appName: z.string().trim().min(1).max(CONFIG_LIMITS.appName),
  brandWord: z.string().trim().min(1).max(CONFIG_LIMITS.brandWord),
  brandInitials: z.string().trim().min(1).max(CONFIG_LIMITS.brandInitials),
  brandTagline: z.string().trim().max(CONFIG_LIMITS.brandTagline),
  footerNote: z.string().trim().max(CONFIG_LIMITS.footerNote),
  loginTitle: z.string().trim().min(1).max(CONFIG_LIMITS.loginTitle),
  loginSubtitle: z.string().trim().max(CONFIG_LIMITS.loginSubtitle),
  announcement: z.string().trim().max(CONFIG_LIMITS.announcement),
  menu: z.record(z.string(), menuEntrySchema).default({}),
  groupLabels: z.record(z.string(), z.string().trim().max(CONFIG_LIMITS.groupLabel)).default({}),
  options: z.object({
    landingPath: z.string().trim().min(1).max(120),
    showScanButton: z.boolean(),
    backupAutoUpload: z.boolean(),
    documentsMaxMb: z.number().int().min(CONFIG_LIMITS.documentsMaxMb.min).max(CONFIG_LIMITS.documentsMaxMb.max),
  }),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'settings.manage', roles: ['ADMIN'] });
    return NextResponse.json({ config: await getAppConfig() });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'settings.manage', roles: ['ADMIN'] });
    const body = schema.parse(await readJson(request));
    const candidate = mergeAppConfig(defaultAppConfig(), body);
    const landing = MENU_ITEMS.find((i) => i.href === candidate.options.landingPath);
    if (!landing) throw new ApiError(422, 'Choose a valid start page from the menu list.', 'INVALID_LANDING_PAGE');
    if (landing.key !== 'dashboard' && candidate.menu[landing.key]?.hidden) {
      throw new ApiError(422, 'The start page cannot be hidden. Show it in the menu or choose another start page.', 'LANDING_PAGE_HIDDEN');
    }
    const saved = await saveAppConfig(candidate, user.id);
    await auditSafe({
      userId: user.id, action: 'APP_CONFIG_UPDATED', entityType: 'SETTINGS',
      details: {
        landingPath: saved.options.landingPath,
        hiddenMenus: Object.entries(saved.menu).filter(([, v]) => v.hidden).map(([k]) => k),
        customLabels: Object.entries(saved.menu).filter(([, v]) => v.label).length,
      },
    });
    return NextResponse.json({ config: saved, message: 'App configuration saved. Changes apply to all users on the next page load.' });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'settings.manage', roles: ['ADMIN'] });
    const config = await resetAppConfig();
    await auditSafe({ userId: user.id, action: 'APP_CONFIG_RESET', entityType: 'SETTINGS' });
    return NextResponse.json({ config, message: 'Saved configuration removed. The app uses .env and config/app.config.json values again.' });
  } catch (error) {
    return jsonError(error);
  }
}
