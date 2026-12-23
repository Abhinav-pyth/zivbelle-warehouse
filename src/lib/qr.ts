import QRCode from 'qrcode';
import sharp from 'sharp';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { prisma } from './db';
import { decodeFileData } from './file-assets';
import { ApiError } from './http';

export type QrType = 'INSTAGRAM' | 'FACEBOOK' | 'YOUTUBE' | 'WHATSAPP' | 'WEBSITE' | 'GOOGLE_MAPS' | 'VCARD' | 'CUSTOM';

export interface QrInput {
  title: string;
  type: QrType;
  category?: string;
  description?: string;
  destinationUrl?: string;
  whatsappPhone?: string;
  whatsappMessage?: string;
  vcard?: {
    firstName: string;
    lastName?: string;
    phone?: string;
    email?: string;
    organization?: string;
    website?: string;
  };
  foregroundColor: string;
  backgroundColor: string;
  errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H';
  size: number;
  logoEnabled: boolean;
  isTracked: boolean;
}

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const qrInputSchema = z.object({
  title: z.string({ required_error: 'Enter a QR title.', invalid_type_error: 'Enter a QR title.' }).trim().min(1, 'Enter a QR title.').max(120, 'Use 120 characters or fewer for the title.'),
  type: z.enum(['INSTAGRAM', 'FACEBOOK', 'YOUTUBE', 'WHATSAPP', 'WEBSITE', 'GOOGLE_MAPS', 'VCARD', 'CUSTOM']),
  category: z.string().trim().max(60).optional().or(z.literal('')),
  description: z.string().trim().max(500).optional().or(z.literal('')),
  destinationUrl: z.string().trim().max(2000).optional().or(z.literal('')),
  whatsappPhone: z.string().trim().max(30).optional().or(z.literal('')),
  whatsappMessage: z.string().trim().max(500).optional().or(z.literal('')),
  vcard: z.object({
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().max(80).optional().or(z.literal('')),
    phone: z.string().trim().max(30).optional().or(z.literal('')),
    email: z.string().trim().max(120).optional().or(z.literal('')),
    organization: z.string().trim().max(120).optional().or(z.literal('')),
    website: z.string().trim().max(500).optional().or(z.literal('')),
  }).optional(),
  foregroundColor: hexColor.default('#000000'),
  backgroundColor: hexColor.default('#FFFFFF'),
  errorCorrectionLevel: z.enum(['L', 'M', 'Q', 'H']).default('M'),
  size: z.number().int().min(128).max(1024).default(512),
  logoEnabled: z.boolean().default(false),
  isTracked: z.boolean().default(false),
});

function invalidQr(message: string) {
  return new ApiError(422, message, 'VALIDATION_ERROR');
}

function ensureHttpsUrl(value: string, allowedHosts?: string[]): string {
  let url: URL;
  try { url = new URL(value); } catch { throw invalidQr('Enter a valid URL that starts with https://.'); }
  if (url.protocol !== 'https:') throw invalidQr('Only HTTPS URLs are allowed.');
  if (allowedHosts && !allowedHosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
    throw invalidQr(`URL must point to ${allowedHosts.join(' or ')}.`);
  }
  return url.toString();
}

export function buildPayload(input: QrInput): string {
  switch (input.type) {
    case 'INSTAGRAM':
      return ensureHttpsUrl(input.destinationUrl || '', ['instagram.com']);
    case 'FACEBOOK':
      return ensureHttpsUrl(input.destinationUrl || '', ['facebook.com', 'fb.com']);
    case 'YOUTUBE':
      return ensureHttpsUrl(input.destinationUrl || '', ['youtube.com', 'youtu.be']);
    case 'WEBSITE':
    case 'CUSTOM':
      return ensureHttpsUrl(input.destinationUrl || '');
    case 'GOOGLE_MAPS':
      return ensureHttpsUrl(input.destinationUrl || '', ['google.com', 'maps.app.goo.gl', 'goo.gl']);
    case 'WHATSAPP': {
      const phone = (input.whatsappPhone || '').replace(/[^\d]/g, '');
      if (phone.length < 8 || phone.length > 15) throw invalidQr('Enter a valid international phone number.');
      const base = `https://wa.me/${phone}`;
      const message = (input.whatsappMessage || '').trim();
      return message ? `${base}?text=${encodeURIComponent(message)}` : base;
    }
    case 'VCARD': {
      const v = input.vcard;
      if (!v) throw invalidQr('Contact details are required.');
      const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
      const name = `${v.lastName || ''};${v.firstName}`.trim();
      lines.push(`N:${name}`);
      lines.push(`FN:${[v.firstName, v.lastName].filter(Boolean).join(' ')}`);
      if (v.organization) lines.push(`ORG:${v.organization}`);
      if (v.phone) lines.push(`TEL:${v.phone}`);
      if (v.email) lines.push(`EMAIL:${v.email}`);
      if (v.website) lines.push(`URL:${v.website}`);
      lines.push('END:VCARD');
      return lines.join('\n');
    }
    default:
      throw invalidQr('Unsupported QR type.');
  }
}

export function normalizeQrInput(raw: unknown): QrInput {
  const parsed = qrInputSchema.parse(raw);
  const input: QrInput = {
    title: parsed.title,
    type: parsed.type,
    category: parsed.category || undefined,
    description: parsed.description || undefined,
    destinationUrl: parsed.destinationUrl || undefined,
    whatsappPhone: parsed.whatsappPhone || undefined,
    whatsappMessage: parsed.whatsappMessage || undefined,
    vcard: parsed.vcard ? {
      firstName: parsed.vcard.firstName,
      lastName: parsed.vcard.lastName || undefined,
      phone: parsed.vcard.phone || undefined,
      email: parsed.vcard.email || undefined,
      organization: parsed.vcard.organization || undefined,
      website: parsed.vcard.website || undefined,
    } : undefined,
    foregroundColor: parsed.foregroundColor,
    backgroundColor: parsed.backgroundColor,
    errorCorrectionLevel: parsed.logoEnabled ? 'H' : parsed.errorCorrectionLevel,
    size: parsed.size,
    logoEnabled: parsed.logoEnabled,
    isTracked: parsed.isTracked,
  };
  buildPayload(input); // validate
  return input;
}

export async function getQrLogoBuffer(): Promise<Buffer | null> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: 'qr_logo_file_id' } });
    const id = (row?.value as { id?: string } | null)?.id;
    if (!id) return null;
    const asset = await prisma.fileAsset.findUnique({ where: { id }, select: { data: true, encoding: true } });
    if (!asset) return null;
    return Buffer.from(decodeFileData(asset.data, asset.encoding));
  } catch {
    return null;
  }
}

const defaultQrLogoCaches: Record<'black' | 'white', Buffer | null | undefined> = { black: undefined, white: undefined };

function getDefaultQrLogoBuffer(variant: 'black' | 'white' = 'black'): Buffer | null {
  if (defaultQrLogoCaches[variant] !== undefined) return defaultQrLogoCaches[variant] as Buffer | null;
  const fileName = variant === 'white' ? 'white logo.png' : 'black logo.png';
  try {
    defaultQrLogoCaches[variant] = fs.readFileSync(path.join(process.cwd(), 'public', fileName));
  } catch {
    defaultQrLogoCaches[variant] = null;
  }
  return defaultQrLogoCaches[variant] as Buffer | null;
}

function isLightColor(hex: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return true;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
}

async function logoBuffer(size: number, logo?: Buffer | null, backgroundColor?: string) {
  const logoSize = Math.max(24, Math.round(size * 0.18));
  const source = logo ?? getDefaultQrLogoBuffer(isLightColor(backgroundColor || '#FFFFFF') ? 'black' : 'white');
  if (source) return sharp(source).resize(logoSize, logoSize, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${logoSize}" height="${logoSize}"><rect width="100%" height="100%" rx="6" fill="#ffffff"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="Arial, sans-serif" font-size="${Math.round(logoSize * 0.42)}" font-weight="700" fill="#111111">ZB</text></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function generateQrPng(payload: string, input: Pick<QrInput, 'foregroundColor' | 'backgroundColor' | 'errorCorrectionLevel' | 'size' | 'logoEnabled'>, logo?: Buffer | null) {
  const qrBuffer = await QRCode.toBuffer(payload, {
    type: 'png',
    width: input.size,
    margin: 2,
    errorCorrectionLevel: input.errorCorrectionLevel,
    color: { dark: input.foregroundColor, light: input.backgroundColor },
  });
  if (!input.logoEnabled) return qrBuffer;
  const logoBufferResolved = await logoBuffer(input.size, logo ?? await getQrLogoBuffer(), input.backgroundColor);
  return sharp(qrBuffer).composite([{ input: logoBufferResolved, gravity: 'center' }]).png().toBuffer();
}

export async function generateQrSvg(payload: string, input: Pick<QrInput, 'foregroundColor' | 'backgroundColor' | 'errorCorrectionLevel' | 'size' | 'logoEnabled'>, logo?: Buffer | null) {
  let svg = await QRCode.toString(payload, {
    type: 'svg',
    width: input.size,
    margin: 2,
    errorCorrectionLevel: input.errorCorrectionLevel,
    color: { dark: input.foregroundColor, light: input.backgroundColor },
  });
  if (input.logoEnabled) {
    const logoSize = Math.max(24, Math.round(input.size * 0.18));
    const x = (input.size - logoSize) / 2;
    const y = x;
    const resolved = logo ?? await getQrLogoBuffer() ?? getDefaultQrLogoBuffer(isLightColor(input.backgroundColor) ? 'black' : 'white');
    if (resolved) {
      const overlay = `<image x="${x}" y="${y}" width="${logoSize}" height="${logoSize}" href="data:image/png;base64,${resolved.toString('base64')}" />`;
      svg = svg.replace('</svg>', `${overlay}</svg>`);
    } else {
      const fontSize = Math.round(logoSize * 0.42);
      const overlay = `<rect x="${x}" y="${y}" width="${logoSize}" height="${logoSize}" rx="6" fill="#ffffff"/><text x="${input.size / 2}" y="${input.size / 2 + fontSize * 0.1}" dominant-baseline="middle" text-anchor="middle" font-family="Arial, sans-serif" font-size="${fontSize}" font-weight="700" fill="#111111">ZB</text>`;
      svg = svg.replace('</svg>', `${overlay}</svg>`);
    }
  }
  return svg;
}
