import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, parseSearchParams } from '@/lib/http';
import { serialize } from '@/lib/utils';

export const dynamic = 'force-dynamic';

type SearchItem = { id: string; title: string; subtitle?: string; href: string };

export async function GET(request: Request) {
  try {
    await requireApiUser(request);
    const q = parseSearchParams(request.url).get('q').trim();
    if (q.length < 2) return NextResponse.json({ groups: [] });
    const like = { contains: q, mode: 'insensitive' as const };
    const [products, variants, orders, customers, suppliers, manufacturers, contacts, documents] = await Promise.all([
      prisma.product.findMany({ where: { deletedAt: null, OR: [{ name: like }, { productCode: like }, { designCode: like }] }, select: { id: true, name: true, productCode: true }, take: 6, orderBy: { name: 'asc' } }),
      prisma.productVariant.findMany({ where: { deletedAt: null, OR: [{ sku: like }, { barcodeValue: like }] }, select: { id: true, sku: true, product: { select: { name: true } } }, take: 6, orderBy: { sku: 'asc' } }),
      prisma.order.findMany({ where: { OR: [{ orderNumber: like }, { externalOrderId: like }, { customer: { name: like } }] }, select: { id: true, orderNumber: true, customer: { select: { name: true } } }, take: 6, orderBy: { createdAt: 'desc' } }),
      prisma.customer.findMany({ where: { OR: [{ name: like }, { email: like }, { phone: like }] }, select: { id: true, name: true, email: true, phone: true }, take: 6, orderBy: { name: 'asc' } }),
      prisma.supplier.findMany({ where: { deletedAt: null, OR: [{ name: like }, { contactPerson: like }, { email: like }] }, select: { id: true, name: true, contactPerson: true }, take: 6, orderBy: { name: 'asc' } }),
      prisma.manufacturer.findMany({ where: { deletedAt: null, OR: [{ name: like }, { contactPerson: like }, { phone: like }, { email: like }] }, select: { id: true, name: true, contactPerson: true }, take: 6, orderBy: { name: 'asc' } }),
      prisma.importantContact.findMany({ where: { OR: [{ name: like }, { phone: like }, { email: like }, { company: like }] }, select: { id: true, name: true, role: true, company: true }, take: 6, orderBy: { name: 'asc' } }),
      prisma.companyDocument.findMany({ where: { OR: [{ title: like }, { fileName: like }, { category: like }] }, select: { id: true, title: true, category: true }, take: 6, orderBy: { updatedAt: 'desc' } }),
    ]);

    const groups = [
      { title: 'Products', items: products.map((p) => ({ id: p.id, title: p.name, subtitle: p.productCode, href: `/products` })) },
      { title: 'SKUs', items: variants.map((v) => ({ id: v.id, title: v.sku, subtitle: v.product.name, href: `/variants` })) },
      { title: 'Orders', items: orders.map((o) => ({ id: o.id, title: o.orderNumber, subtitle: o.customer.name, href: `/orders` })) },
      { title: 'Customers', items: customers.map((c) => ({ id: c.id, title: c.name, subtitle: c.email ?? c.phone ?? '', href: `/orders` })) },
      { title: 'Suppliers', items: suppliers.map((s) => ({ id: s.id, title: s.name, subtitle: s.contactPerson ?? '', href: `/suppliers` })) },
      { title: 'Manufacturers', items: manufacturers.map((m) => ({ id: m.id, title: m.name, subtitle: m.contactPerson ?? '', href: `/manufacturers` })) },
      { title: 'Important contacts', items: contacts.map((c) => ({ id: c.id, title: c.name, subtitle: [c.role, c.company].filter(Boolean).join(' · '), href: `/contacts` })) },
      { title: 'Company documents', items: documents.map((d) => ({ id: d.id, title: d.title, subtitle: d.category, href: `/documents` })) },
    ].filter((g) => g.items.length > 0);

    return NextResponse.json(serialize({ groups }));
  } catch (error) {
    return jsonError(error);
  }
}
