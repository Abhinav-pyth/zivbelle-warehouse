import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { QRCodeReader, HybridBinarizer, BinaryBitmap, RGBLuminanceSource } from '@zxing/library';
import { buildPayload, generateQrPng, generateQrSvg, normalizeQrInput } from '@/lib/qr';

async function decodePng(buffer: Buffer): Promise<string> {
  const image = sharp(buffer);
  const { data, info } = await image.raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  const luminance = new Uint8ClampedArray(info.width * info.height);
  for (let i = 0; i < luminance.length; i += 1) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    luminance[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  const source = new RGBLuminanceSource(luminance, info.width, info.height);
  const bitmap = new BinaryBitmap(new HybridBinarizer(source));
  const reader = new QRCodeReader();
  const result = reader.decode(bitmap);
  return result.getText();
}

describe('QR Code Studio helpers', () => {
  it('builds an Instagram payload', () => {
    const payload = buildPayload({
      title: 'Instagram',
      type: 'INSTAGRAM',
      destinationUrl: 'https://instagram.com/zivbelle',
      foregroundColor: '#000000',
      backgroundColor: '#FFFFFF',
      errorCorrectionLevel: 'M',
      size: 256,
      logoEnabled: false,
      isTracked: false,
    });
    expect(payload).toBe('https://instagram.com/zivbelle');
  });

  it('builds a WhatsApp payload with prefilled message', () => {
    const payload = buildPayload({
      title: 'WhatsApp',
      type: 'WHATSAPP',
      whatsappPhone: '+91 98765 43210',
      whatsappMessage: 'Hello Zivbelle! I am interested in your footwear collection.',
      foregroundColor: '#000000',
      backgroundColor: '#FFFFFF',
      errorCorrectionLevel: 'M',
      size: 256,
      logoEnabled: false,
      isTracked: false,
    });
    expect(payload).toContain('https://wa.me/919876543210?text=');
    expect(decodeURIComponent(payload)).toContain('Hello Zivbelle!');
  });

  it('gives a clear message when the title is empty', () => {
    expect(() => normalizeQrInput({
      title: '   ',
      type: 'WEBSITE',
      destinationUrl: 'https://zivbelle.example/shop',
    })).toThrow('Enter a QR title.');
  });

  it('rejects non-https URLs', () => {
    expect(() => normalizeQrInput({
      title: 'Bad',
      type: 'WEBSITE',
      destinationUrl: 'http://example.com',
      foregroundColor: '#000000',
      backgroundColor: '#FFFFFF',
      errorCorrectionLevel: 'M',
      size: 256,
      logoEnabled: false,
      isTracked: false,
    })).toThrow();
  });

  it('generates a PNG that decodes to the expected payload', async () => {
    const input = normalizeQrInput({
      title: 'Website',
      type: 'WEBSITE',
      destinationUrl: 'https://zivbelle.example/shop',
      foregroundColor: '#112233',
      backgroundColor: '#FFFFFF',
      errorCorrectionLevel: 'M',
      size: 256,
      logoEnabled: false,
      isTracked: false,
    });
    const payload = buildPayload(input);
    const png = await generateQrPng(payload, input);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const decoded = await decodePng(png);
    expect(decoded).toBe(payload);
  });

  it('generates an SVG', async () => {
    const input = normalizeQrInput({
      title: 'Website',
      type: 'WEBSITE',
      destinationUrl: 'https://zivbelle.example/shop',
      foregroundColor: '#000000',
      backgroundColor: '#FFFFFF',
      errorCorrectionLevel: 'H',
      size: 256,
      logoEnabled: true,
      isTracked: false,
    });
    const svg = await generateQrSvg(buildPayload(input), input);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('data:image/png;base64');
  });
});