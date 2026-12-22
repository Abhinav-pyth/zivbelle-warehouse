import { prisma } from './db';

export interface SearchItem {
  id: string;
  title: string;
  subtitle?: string;
  href: string;
}

export interface SearchGroup {
  title: string;
  items: SearchItem[];
}

export const PER_GROUP_SEARCH_LIMIT = 6;
export const DEFAULT_SEARCH_LIMIT = 25;
const MAX_SEARCH_LIMIT = 50;

/** Global header search. Returns a small, capped set of groups for a query of at least 2 characters. */
export async function globalSearch(rawQuery: string, limit = DEFAULT_SEARCH_LIMIT): Promise<{ groups: SearchGroup[] }> {
  const q = String(rawQuery ?? '').trim();
  if (q.length < 2) return { groups: [] };
  const max = Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.trunc(Number(limit) || DEFAULT_SEARCH_LIMIT)));
  const take = Math.min(PER_GROUP_SEARCH_LIMIT, max);
  const like = { contains: q, mode: 'insensitive' as const };

  const [products, variants, orders, customers, suppliers, manufacturers, contacts, documents] = await Promise.all([
    prisma.product.findMany({ where: { deletedAt: null, OR: [{ name: like }, { productCode: like }, { designCode: like }] }, select: { id: true, name: true, productCode: true }, take, orderBy: { name: 'asc' } }),
    prisma.productVariant.findMany({ where: { deletedAt: null, OR: [{ sku: like }, { barcodeValue: like }] }, select: { id: true, sku: true, product: { select: { name: true } } }, take, orderBy: { sku: 'asc' } }),
    prisma.order.findMany({ where: { OR: [{ orderNumber: like }, { externalOrderId: like }, { customer: { name: like } }] }, select: { id: true, orderNumber: true, customer: { select: { name: true } } }, take, orderBy: { createdAt: 'desc' } }),
    prisma.customer.findMany({ where: { OR: [{ name: like }, { email: like }, { phone: like }] }, select: { id: true, name: true, email: true, phone: true }, take, orderBy: { name: 'asc' } }),
    prisma.supplier.findMany({ where: { deletedAt: null, OR: [{ name: like }, { contactPerson: like }, { email: like }] }, select: { id: true, name: true, contactPerson: true }, take, orderBy: { name: 'asc' } }),
    prisma.manufacturer.findMany({ where: { deletedAt: null, OR: [{ name: like }, { contactPerson: like }, { phone: like }, { email: like }] }, select: { id: true, name: true, contactPerson: true }, take, orderBy: { name: 'asc' } }),
    prisma.importantContact.findMany({ where: { OR: [{ name: like }, { phone: like }, { email: like }, { company: like }] }, select: { id: true, name: true, role: true, company: true }, take, orderBy: { name: 'asc' } }),
    prisma.companyDocument.findMany({ where: { OR: [{ title: like }, { fileName: like }, { category: like }] }, select: { id: true, title: true, category: true }, take, orderBy: { updatedAt: 'desc' } }),
  ]);

  const allGroups: SearchGroup[] = [
    { title: 'Products', items: products.map((p) => ({ id: p.id, title: p.name, subtitle: p.productCode, href: '/products' })) },
    { title: 'SKUs', items: variants.map((v) => ({ id: v.id, title: v.sku, subtitle: v.product.name, href: '/variants' })) },
    { title: 'Orders', items: orders.map((o) => ({ id: o.id, title: o.orderNumber, subtitle: o.customer.name, href: '/orders' })) },
    { title: 'Customers', items: customers.map((c) => ({ id: c.id, title: c.name, subtitle: c.email ?? c.phone ?? '', href: `/customers/${c.id}` })) },
    { title: 'Suppliers', items: suppliers.map((s) => ({ id: s.id, title: s.name, subtitle: s.contactPerson ?? '', href: '/suppliers' })) },
    { title: 'Manufacturers', items: manufacturers.map((m) => ({ id: m.id, title: m.name, subtitle: m.contactPerson ?? '', href: '/manufacturers' })) },
    { title: 'Important contacts', items: contacts.map((c) => ({ id: c.id, title: c.name, subtitle: [c.role, c.company].filter(Boolean).join(' · '), href: '/contacts' })) },
    { title: 'Company documents', items: documents.map((d) => ({ id: d.id, title: d.title, subtitle: d.category, href: '/documents' })) },
  ];

  // Cap the total number of results across all groups.
  const groups: SearchGroup[] = [];
  let remaining = max;
  for (const group of allGroups) {
    if (remaining <= 0) break;
    if (group.items.length === 0) continue;
    const items = group.items.slice(0, remaining);
    groups.push({ title: group.title, items });
    remaining -= items.length;
  }

  return { groups };
}
