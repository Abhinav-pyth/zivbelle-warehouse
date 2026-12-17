import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import path from 'node:path';
import { createProduct } from '../src/lib/products';
import type { SessionUser } from '../src/lib/auth';

const prisma = new PrismaClient();

async function main() {
  const file = path.join(process.cwd(), 'prisma', 'seed-products.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    manufacturers: Array<Record<string, unknown>>;
    products: Array<Record<string, unknown>>;
  };

  // Admin session user
  const admin = await prisma.user.findFirst({ where: { role: { code: 'ADMIN' } }, include: { role: true } });
  if (!admin) throw new Error('No admin user found. Run seed first.');
  const session: SessionUser = { id: admin.id, name: admin.name, email: admin.email, role: 'ADMIN', roleName: admin.role.name };

  // Manufacturers
  const mfgIdByName = new Map<string, string>();
  for (const m of data.manufacturers) {
    const name = String(m.name);
    const existing = await prisma.manufacturer.findUnique({ where: { name } });
    if (existing) {
      mfgIdByName.set(name, existing.id);
      continue;
    }
    const created = await prisma.manufacturer.create({
      data: {
        name,
        contactPerson: (m.contactPerson as string) ?? null,
        phone: (m.phone as string) ?? null,
        email: (m.email as string) ?? null,
        address: (m.address as string) ?? null,
        notes: (m.notes as string) ?? null,
        bankAccountHolder: (m.bankAccountHolder as string) ?? null,
        bankName: (m.bankName as string) ?? null,
        bankAccountNumber: (m.bankAccountNumber as string) ?? null,
        bankIfsc: (m.bankIfsc as string) ?? null,
        bankBranch: (m.bankBranch as string) ?? null,
        upiId: (m.upiId as string) ?? null,
        isActive: (m.isActive as boolean) ?? true,
      },
    });
    mfgIdByName.set(name, created.id);
    console.log('created manufacturer', name);
  }

  // Lookups, creating missing colours/sizes/locations as needed
  const categories = new Map((await prisma.category.findMany()).map(c => [c.name, c.id]));
  const colours = new Map((await prisma.colour.findMany()).map(c => [c.name, c.id]));
  const sizes = new Map((await prisma.size.findMany()).map(s => [s.label, s.id]));
  const locations = await prisma.warehouseLocation.findMany();
  const locByCode = new Map(locations.map(l => [l.code, l.id]));

  // ensure colours exist
  for (const pr of data.products) {
    for (const v of (pr.variants as Array<Record<string, unknown>>)) {
      const cn = String(v.colourName);
      if (!colours.has(cn)) {
        let code = cn.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
        if (!code) code = 'COL';
        // ensure unique
        let i = 0;
        while (await prisma.colour.findUnique({ where: { code: i ? code + i : code } })) i++;
        const finalCode = i ? code + i : code;
        const c = await prisma.colour.create({ data: { name: cn, code: finalCode } });
        colours.set(cn, c.id);
        console.log('created colour', cn, finalCode);
      }
      const sl = String(v.sizeLabel);
      if (!sizes.has(sl)) {
        const n = parseInt(sl.replace(/[^0-9]/g, ''), 10) || 0;
        const s = await prisma.size.create({ data: { label: sl, sortOrder: n * 10 } });
        sizes.set(sl, s.id);
        console.log('created size', sl);
      }
    }
  }

  let createdProducts = 0;
  let createdVariants = 0;
  let skipped = 0;
  for (const pr of data.products) {
    const categoryName = String(pr.categoryName);
    const categoryId = categories.get(categoryName);
    if (!categoryId) { console.warn('unknown category', categoryName); continue; }
    const designCode = String(pr.designCode);
    const dup = await prisma.product.findFirst({ where: { designCode, categoryId } });
    if (dup) { console.log('skip existing product', pr.name); skipped++; continue; }

    const manufacturerId = pr.manufacturerName ? (mfgIdByName.get(String(pr.manufacturerName)) ?? null) : null;

    const variants = (pr.variants as Array<Record<string, unknown>>).map(v => ({
      colourId: colours.get(String(v.colourName))!,
      sizeId: sizes.get(String(v.sizeLabel))!,
      costPrice: v.costPrice as number,
      sellingPrice: v.sellingPrice as number,
      mrp: v.mrp as number,
      reorderLevel: v.reorderLevel as number,
      locationId: v.locationCode ? (locByCode.get(String(v.locationCode)) ?? null) : null,
      openingStock: v.openingStock as number,
    }));

    // validate lookups
    for (const v of variants) {
      if (!v.colourId) { console.warn('unknown colour for', pr.name); }
      if (!v.sizeId) { console.warn('unknown size for', pr.name); }
    }

    await createProduct({
      name: String(pr.name),
      designCode,
      categoryId,
      manufacturerId,
      brand: (pr.brand as string) ?? 'ZIVBELLE',
      description: (pr.description as string) ?? null,
      imageUrl: (pr.imageUrl as string) ?? null,
      costPrice: pr.costPrice as number,
      sellingPrice: pr.sellingPrice as number,
      mrp: pr.mrp as number,
      hsnCode: String(pr.hsnCode),
      gstRate: pr.gstRate as number,
      isActive: (pr.isActive as boolean) ?? true,
      variants,
    }, session);

    createdProducts++;
    createdVariants += variants.length;
    console.log('created product', pr.name, 'with', variants.length, 'variants');
  }

  console.log(`Done: ${createdProducts} products, ${createdVariants} variants created; ${skipped} skipped.`);
  await prisma.$disconnect();
}

main().catch(e => { console.error(e); process.exit(1); });
