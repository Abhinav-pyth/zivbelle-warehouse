import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { getSkuSettings } from '@/lib/products';
import { DEFAULT_WHATSAPP_MESSAGE } from '@/lib/qr-defaults';
import { DEFAULT_SKU_SETTINGS, mergeSkuSettings, type SkuSettings } from '@/lib/sku';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';
import { CACHE_TAGS, dropCache } from '@/lib/server-cache';
import { kvDelete } from '@/lib/kv';
import { gstinField, phoneField } from '@/lib/validation';

const token = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,8}$/, 'Use 1 to 8 letters or digits.');
const skuSchema = z.object({
  prefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,6}$/, 'Prefix must be 2 to 6 letters or digits.'),
  separator: z.enum(['-', '_', '.']),
  sizePad: z.number().int().min(1).max(4),
  categoryCodes: z.record(z.string(), token),
  colourCodes: z.record(z.string(), token),
}).partial();

const companySchema = z.object({
  name: z.string().trim().min(2).max(200),
  address: z.string().trim().max(500),
  gstin: gstinField,
  phone: phoneField,
  email: z.string().trim().max(200),
  instagramUrl: z.string().trim().max(500).optional(),
  facebookUrl: z.string().trim().max(500).optional(),
  youtubeUrl: z.string().trim().max(500).optional(),
  whatsappPhone: phoneField,
  whatsappMessage: z.string().trim().max(500).optional(),
}).partial();

const schema = z.object({ skuRules: skuSchema.optional(), companyInfo: companySchema.optional() }).refine((d) => d.skuRules || d.companyInfo, { message: 'Nothing to update.' });

async function loadCompany() {
  const row = await prisma.setting.findUnique({ where: { key: 'company_info' } });
  const raw = (row?.value ?? {}) as Record<string, string>;
  return {
    name: raw.name ?? 'ZIVBELLE LIFESTYLE PRIVATE LIMITED',
    address: raw.address ?? 'Indore, Madhya Pradesh, India',
    gstin: raw.gstin ?? '',
    phone: raw.phone ?? '',
    email: raw.email ?? '',
    instagramUrl: raw.instagramUrl ?? '',
    facebookUrl: raw.facebookUrl ?? '',
    youtubeUrl: raw.youtubeUrl ?? '',
    whatsappPhone: raw.whatsappPhone ?? '',
    whatsappMessage: raw.whatsappMessage ?? DEFAULT_WHATSAPP_MESSAGE,
  };
}

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'settings.manage', roles: ['ADMIN'] });
    const [skuRules, companyInfo, categories, colours] = await Promise.all([
      getSkuSettings(), loadCompany(),
      prisma.category.findMany({ orderBy: { name: 'asc' } }),
      prisma.colour.findMany({ orderBy: { name: 'asc' } }),
    ]);
    return NextResponse.json(serialize({ skuRules, companyInfo, categories, colours, defaultSkuRules: DEFAULT_SKU_SETTINGS }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'settings.manage', roles: ['ADMIN'] });
    const body = schema.parse(await readJson(request));
    if (body.skuRules) {
      const current = await getSkuSettings();
      const merged: SkuSettings = mergeSkuSettings({
        ...current,
        ...body.skuRules,
        categoryCodes: { ...current.categoryCodes, ...(body.skuRules.categoryCodes ?? {}) },
        colourCodes: { ...current.colourCodes, ...(body.skuRules.colourCodes ?? {}) },
      });
      // Validate all tokens after merging so a bad code can never be saved.
      for (const [name, code] of Object.entries(merged.categoryCodes)) {
        const parsed = token.safeParse(code);
        if (!parsed.success) throw new ApiError(422, `Invalid category code for ${name}. Use 1 to 8 letters or digits.`, 'INVALID_SKU_RULE');
      }
      for (const [name, code] of Object.entries(merged.colourCodes)) {
        const parsed = token.safeParse(code);
        if (!parsed.success) throw new ApiError(422, `Invalid colour code for ${name}. Use 1 to 8 letters or digits.`, 'INVALID_SKU_RULE');
      }
      await prisma.setting.upsert({
        where: { key: 'sku_rules' },
        create: { key: 'sku_rules', value: merged as unknown as object, updatedById: user.id },
        update: { value: merged as unknown as object, updatedById: user.id },
      });
    }
    if (body.companyInfo) {
      const current = await loadCompany();
      const merged = { ...current, ...body.companyInfo };
      await prisma.setting.upsert({
        where: { key: 'company_info' },
        create: { key: 'company_info', value: merged, updatedById: user.id },
        update: { value: merged, updatedById: user.id },
      });
    }
    await kvDelete('company_info');
    dropCache(CACHE_TAGS.skuRules, CACHE_TAGS.companyInfo);
    await auditSafe({ userId: user.id, action: 'SETTINGS_UPDATED', entityType: 'SETTINGS', details: { skuRulesUpdated: Boolean(body.skuRules), companyInfoUpdated: Boolean(body.companyInfo) } });
    const [skuRules, companyInfo] = await Promise.all([getSkuSettings(), loadCompany()]);
    return NextResponse.json(serialize({ skuRules, companyInfo, message: 'Settings saved. New SKUs use the updated rules; existing SKUs are unchanged.' }));
  } catch (error) {
    return jsonError(error);
  }
}
