import { readFile } from 'fs/promises';
import path from 'path';
import { cache } from 'react';
import { prisma } from './db';
import { DEFAULT_WHATSAPP_MESSAGE } from './qr-defaults';
import { CACHE_TAGS, cachedRead, dropCache } from './server-cache';
import { defaultAppConfig, mergeAppConfig, type AppConfig } from './app-config';

export const APP_CONFIG_SETTING_KEY = 'app_config';

export interface CompanyInfo {
  name: string;
  address: string;
  gstin: string;
  phone: string;
  email: string;
  instagramUrl?: string;
  facebookUrl?: string;
  youtubeUrl?: string;
  whatsappPhone?: string;
  whatsappMessage?: string;
}

function envFlag(name: string): boolean | undefined {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return undefined;
  if (['1', 'true', 'yes', 'on'].includes(raw)) return true;
  if (['0', 'false', 'no', 'off'].includes(raw)) return false;
  return undefined;
}

/** Values from .env (property file). Empty values are skipped. */
function envPatch(): Record<string, unknown> {
  const env = process.env;
  const patch: Record<string, unknown> = {};
  const strings: [string, string][] = [
    ['APP_NAME', 'appName'], ['BRAND_WORD', 'brandWord'], ['BRAND_INITIALS', 'brandInitials'], ['BRAND_TAGLINE', 'brandTagline'],
    ['FOOTER_NOTE', 'footerNote'], ['LOGIN_TITLE', 'loginTitle'], ['LOGIN_SUBTITLE', 'loginSubtitle'], ['ANNOUNCEMENT', 'announcement'],
  ];
  for (const [envKey, field] of strings) {
    const value = env[envKey]?.trim();
    if (value) patch[field] = value;
  }
  const options: Record<string, unknown> = {};
  if (env.DEFAULT_LANDING_PAGE?.trim()) options.landingPath = env.DEFAULT_LANDING_PAGE.trim();
  const showScan = envFlag('SHOW_SCAN_BUTTON');
  if (showScan !== undefined) options.showScanButton = showScan;
  const autoUpload = envFlag('BACKUP_AUTO_UPLOAD');
  if (autoUpload !== undefined) options.backupAutoUpload = autoUpload;
  const maxMb = Number(env.DOCUMENTS_MAX_MB);
  if (env.DOCUMENTS_MAX_MB?.trim() && Number.isFinite(maxMb)) options.documentsMaxMb = maxMb;
  if (Object.keys(options).length) patch.options = options;
  return patch;
}

function configFilePath() {
  return process.env.APP_CONFIG_FILE?.trim() || path.join(process.cwd(), 'config', 'app.config.json');
}

async function filePatch(): Promise<unknown> {
  try {
    const raw = await readFile(configFilePath(), 'utf8');
    return JSON.parse(raw) as unknown;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code !== 'ENOENT') console.warn('[app-config] Could not read config file. Using defaults:', error instanceof Error ? error.message : String(error));
    return {};
  }
}

/**
 * Resolve the app config. Order (later wins): built-in defaults, .env values,
 * config/app.config.json property file, then the saved database row (Settings page).
 */
/** Cached across requests; dropped when the config is saved or reset. */
const loadAppConfig = cachedRead('app-config', [CACHE_TAGS.appConfig], async (): Promise<AppConfig> => {
  let config = mergeAppConfig(defaultAppConfig(), envPatch());
  config = mergeAppConfig(config, await filePatch());
  try {
    const row = await prisma.setting.findUnique({ where: { key: APP_CONFIG_SETTING_KEY } });
    if (row) config = mergeAppConfig(config, row.value);
  } catch (error) {
    // Allow the build and error pages to work when the database is not ready.
    console.warn('[app-config] Could not read app config from database:', error instanceof Error ? error.message : String(error));
  }
  return config;
}, 300);

/** Cached per request so the layout and the page share one read. */
export const getAppConfig = cache(() => loadAppConfig());

export async function saveAppConfig(config: AppConfig, userId: string) {
  await prisma.setting.upsert({
    where: { key: APP_CONFIG_SETTING_KEY },
    create: { key: APP_CONFIG_SETTING_KEY, value: config as unknown as object, updatedById: userId },
    update: { value: config as unknown as object, updatedById: userId },
  });
  dropCache(CACHE_TAGS.appConfig);
  return config;
}

export async function resetAppConfig() {
  await prisma.setting.deleteMany({ where: { key: APP_CONFIG_SETTING_KEY } });
  dropCache(CACHE_TAGS.appConfig);
  return getAppConfig();
}

/** Company legal details, used on printouts, login footer and the config page. */
const loadCompanyInfo = cachedRead('company-info', [CACHE_TAGS.companyInfo], async (): Promise<CompanyInfo> => {
  let raw: Record<string, unknown> = {};
  try {
    const row = await prisma.setting.findUnique({ where: { key: 'company_info' } });
    raw = (row?.value ?? {}) as Record<string, unknown>;
  } catch {
    // Fall back to environment values when the database is not ready.
  }
  const pick = (key: string, fallback: string) => {
    const value = typeof raw[key] === 'string' ? String(raw[key]).trim() : '';
    return value || fallback;
  };
  return {
    name: pick('name', process.env.COMPANY_NAME?.trim() || 'ZIVBELLE LIFESTYLE PRIVATE LIMITED'),
    address: pick('address', process.env.COMPANY_ADDRESS?.trim() || 'Indore, Madhya Pradesh, India'),
    gstin: pick('gstin', process.env.COMPANY_GSTIN?.trim() || ''),
    phone: pick('phone', process.env.COMPANY_PHONE?.trim() || ''),
    email: pick('email', process.env.COMPANY_EMAIL?.trim() || ''),
    instagramUrl: pick('instagramUrl', process.env.COMPANY_INSTAGRAM_URL?.trim() || ''),
    facebookUrl: pick('facebookUrl', process.env.COMPANY_FACEBOOK_URL?.trim() || ''),
    youtubeUrl: pick('youtubeUrl', process.env.COMPANY_YOUTUBE_URL?.trim() || ''),
    whatsappPhone: pick('whatsappPhone', process.env.COMPANY_WHATSAPP_PHONE?.trim() || ''),
    whatsappMessage: pick('whatsappMessage', process.env.COMPANY_WHATSAPP_MESSAGE?.trim() || DEFAULT_WHATSAPP_MESSAGE),
  };
}, 300);

export const getCompanyInfo = cache(() => loadCompanyInfo());
