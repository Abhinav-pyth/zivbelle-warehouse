import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { toCsv } from '@/lib/tabular';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'products.read' });
    const products = await prisma.product.findMany({
      where: { deletedAt: null },
      include: { category: { select: { name: true } }, manufacturer: { select: { name: true } }, variants: { where: { deletedAt: null } } },
      orderBy: { name: 'asc' },
    });
    const columns = [
      { key: 'productCode', label: 'Product code' },
      { key: 'name', label: 'Name' },
      { key: 'designCode', label: 'Design code' },
      { key: 'category', label: 'Category' },
      { key: 'manufacturer', label: 'Manufacturer' },
      { key: 'brand', label: 'Brand' },
      { key: 'costPrice', label: 'Cost price' },
      { key: 'sellingPrice', label: 'Selling price' },
      { key: 'mrp', label: 'MRP' },
      { key: 'hsnCode', label: 'HSN' },
      { key: 'gstRate', label: 'GST %' },
      { key: 'variantCount', label: 'Variants' },
      { key: 'isActive', label: 'Active' },
    ];
    const rows = products.map((p) => ({
      productCode: p.productCode,
      name: p.name,
      designCode: p.designCode,
      category: p.category.name,
      manufacturer: p.manufacturer?.name ?? '',
      brand: p.brand,
      costPrice: Number(p.costPrice),
      sellingPrice: Number(p.sellingPrice),
      mrp: Number(p.mrp),
      hsnCode: p.hsnCode,
      gstRate: Number(p.gstRate),
      variantCount: p.variants.length,
      isActive: p.isActive ? 'Yes' : 'No',
    }));
    const csv = toCsv(columns, rows);
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="products.csv"',
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}