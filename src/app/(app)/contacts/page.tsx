import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { serialize } from '@/lib/utils';
import { listContacts } from '@/lib/contacts';
import { ContactsClient } from './contacts-client';

export const metadata: Metadata = { title: 'Important Contacts' };
export const dynamic = 'force-dynamic';

export default async function ContactsPage() {
  const user = await requirePageUser();
  const canWrite = user.role === 'ADMIN' || user.role === 'WAREHOUSE_MANAGER';
  const [contacts, suppliers, manufacturers, partners, companyRow] = await Promise.all([
    listContacts(),
    prisma.supplier.findMany({ where: { deletedAt: null, isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, contactPerson: true, phone: true, email: true } }),
    prisma.manufacturer.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' }, select: { id: true, name: true, contactPerson: true, phone: true, email: true } }),
    prisma.partner.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, phone: true, email: true } }),
    prisma.setting.findUnique({ where: { key: 'company_info' } }),
  ]);
  const company = (companyRow?.value ?? {}) as Record<string, string>;
  const otherNumbers: { id: string; source: string; name: string; person: string | null; phone: string | null; email: string | null }[] = [];
  if (company.name && (company.phone || company.email)) {
    otherNumbers.push({ id: 'company', source: 'Company', name: company.name, person: company.address || null, phone: company.phone || null, email: company.email || null });
  }
  for (const s of suppliers) {
    if (s.phone || s.email) otherNumbers.push({ id: `supplier-${s.id}`, source: 'Supplier', name: s.name, person: s.contactPerson, phone: s.phone, email: s.email });
  }
  for (const m of manufacturers) {
    if (m.phone || m.email) otherNumbers.push({ id: `manufacturer-${m.id}`, source: 'Manufacturer', name: m.name, person: m.contactPerson, phone: m.phone, email: m.email });
  }
  for (const p of partners) {
    if (p.phone || p.email) otherNumbers.push({ id: `partner-${p.id}`, source: 'Partner', name: p.name, person: null, phone: p.phone, email: p.email });
  }

  return <ContactsClient initial={serialize({ contacts, otherNumbers })} canWrite={canWrite} />;
}
