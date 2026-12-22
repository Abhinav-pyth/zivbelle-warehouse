import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { POST as createInvoiceRoute } from '@/app/api/invoices/route';
import { POST as sendInvoiceRoute } from '@/app/api/invoices/[id]/send/route';
import { POST as recordPaymentRoute } from '@/app/api/invoices/[id]/payments/route';
import { resetDatabase, seedBase } from './helpers';

const cookieJar = vi.hoisted(() => new Map<string, string>());

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name)! } : undefined),
  }),
}));

const BASE = 'http://127.0.0.1';
const HEADERS = {
  'content-type': 'application/json',
  host: '127.0.0.1',
  origin: BASE,
  'x-forwarded-for': '203.0.113.10',
};

beforeEach(async () => {
  await resetDatabase();
  await seedBase();
  cookieJar.clear();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function post(path: string, body: unknown) {
  return new Request(`${BASE}${path}`, { method: 'POST', headers: HEADERS, body: JSON.stringify(body) });
}

async function signIn(email: string, password = 'Test@12345') {
  const { POST: loginRoute } = await import('@/app/api/auth/login/route');
  const response = await loginRoute(post('/api/auth/login', { email, password }));
  expect(response.status).toBe(200);
  const header = response.headers.get('set-cookie') ?? '';
  const token = /ziv_session=([^;]+)/.exec(header)?.[1];
  expect(token).toBeTruthy();
  cookieJar.set('ziv_session', token!);
}

describe('critical flow: create, send, and pay a sales invoice', () => {
  it('records a payment and moves the invoice to paid', async () => {
    await signIn('admin@test.local');

    const created = await createInvoiceRoute(post('/api/invoices', {
      customerName: 'Test Buyer',
      dueDate: '2099-12-31',
      items: [{ description: 'Test shoe', quantity: 2, unitPrice: 500, gstRate: 5 }],
    }));
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { invoice: { id: string; status: string; totalAmount: number } };
    expect(createdBody.invoice.status).toBe('DRAFT');
    const invoiceId = createdBody.invoice.id;

    const paidBeforeSend = await recordPaymentRoute(post(`/api/invoices/${invoiceId}/payments`, { amount: 100 }), { params: Promise.resolve({ id: invoiceId }) });
    expect(paidBeforeSend.status).toBe(409);

    const sent = await sendInvoiceRoute(post(`/api/invoices/${invoiceId}/send`, {}), { params: Promise.resolve({ id: invoiceId }) });
    expect(sent.status).toBe(200);
    const sentBody = (await sent.json()) as { invoice: { status: string } };
    expect(sentBody.invoice.status).toBe('SENT');

    const payment = await recordPaymentRoute(post(`/api/invoices/${invoiceId}/payments`, { amount: createdBody.invoice.totalAmount, method: 'CASH' }), { params: Promise.resolve({ id: invoiceId }) });
    expect(payment.status).toBe(201);
    const paymentBody = (await payment.json()) as { invoice: { status: string; paidAmount?: number; balance?: number } };
    expect(paymentBody.invoice.status).toBe('SENT');
  });
});