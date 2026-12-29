import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { serialize } from '@/lib/utils';
import { getCategories, getColours, getLocations, getManufacturers, getSizes } from '@/lib/reference-data';
import { ProductsClient } from './products-client';
import { landedCost } from '@/lib/cost-breakdown';

export const metadata: Metadata = { title: 'Products' };
export const dynamic = 'force-dynamic';

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ search?: string; categoryId?: string; manufacturerId?: string; active?: string; page?: string }> }) {
  const user = await requirePageUser('products.read');
  const sp = await searchParams;
  const search = (sp.search ?? '').trim();
  const categoryId = sp.categoryId ?? '';
  const manufacturerId = sp.manufacturerId ?? '';
  const active = sp.active ?? '';
  const page = Math.max(1, Number(sp.page) || 1);
  const pageSize = 25;

  const where = {
    deletedAt: null,
    ...(categoryId ? { categoryId } : {}),
    ...(manufacturerId ? { manufacturerId } : {}),
    ...(active === 'true' ? { isActive: true } : active === 'false' ? { isActive: false } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search } },
            { designCode: { contains: search } },
            { productCode: { contains: search } },
            { variants: { some: { sku: { contains: search } } } },
          ],
        }
      : {}),
  };

  const [total, products, categories, manufacturers, colours, sizes, locations] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        category: true,
        manufacturer: true,
        variants: { where: { deletedAt: null }, select: { id: true, isActive: true, balance: { select: { onHand: true, reserved: true, damaged: true } } } },
      },
    }),
    getCategories(),
    getManufacturers(),
    getColours(),
    getSizes(),
    getLocations(),
  ]);

  const items = products.map((p) => ({
    id: p.id, productCode: p.productCode, aliasName: p.aliasName, name: p.name, designCode: p.designCode, brand: p.brand, description: p.description,
    imageUrl: p.imageUrl, categoryId: p.categoryId, categoryName: p.category.name,
    manufacturerId: p.manufacturerId, manufacturerName: p.manufacturer?.name ?? null, costPrice: Number(p.costPrice),
    transportCost: Number(p.transportCost), transferCost: Number(p.transferCost), boxCost: Number(p.boxCost), polytheneCost: Number(p.polytheneCost), paperCost: Number(p.paperCost),
    barcodePrinterCost: Number(p.barcodePrinterCost), barcodeReaderCost: Number(p.barcodeReaderCost), barcodePaperCost: Number(p.barcodePaperCost), otherCost: Number(p.otherCost),
    actualCost: landedCost(Number(p.costPrice), p),
    sellingPrice: Number(p.sellingPrice), mrp: Number(p.mrp), hsnCode: p.hsnCode, gstRate: Number(p.gstRate), isActive: p.isActive,
    variantCount: p.variants.length,
    activeVariantCount: p.variants.filter((v) => v.isActive).length,
    totalStock: p.variants.reduce((s, v) => s + (v.balance?.onHand ?? 0), 0),
    availableStock: p.variants.reduce((s, v) => s + ((v.balance?.onHand ?? 0) - (v.balance?.reserved ?? 0)), 0),
  }));

  return (
    <ProductsClient
      initial={{ items, total, page, pageSize, search, categoryId, manufacturerId, active }}
      meta={serialize({ categories, manufacturers, colours, sizes, locations })}
      canWrite={can(user.role, 'products.write')}
      canDelete={can(user.role, 'products.delete')}
    />
  );
}
