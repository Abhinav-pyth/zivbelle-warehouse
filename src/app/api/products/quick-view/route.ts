import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, parseSearchParams } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { variantInclude } from '@/lib/products';
import { can } from '@/lib/permissions';
import { formatLocation } from '@/lib/location';
import { landedCost, readCostBreakdown, type CostComponentKey } from '@/lib/cost-breakdown';

const SALES_PERIOD_DAYS = 30;

export async function GET(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'products.read' });
    const q = parseSearchParams(request.url);
    const productId = q.get('productId').trim();
    const variantId = q.get('variantId').trim();
    if (!productId && !variantId) throw new ApiError(400, 'productId or variantId is required.', 'MISSING_ID');
    if (productId && variantId) throw new ApiError(400, 'Provide only one of productId or variantId.', 'AMBIGUOUS_ID');

    const canViewCost = can(user.role, 'reports.financial');
    const canViewSupplier = can(user.role, 'suppliers.read');
    const costFields = (product: { costPrice: unknown } & Partial<Record<CostComponentKey, unknown>>) => {
      if (!canViewCost) return {};
      const costBreakdown = readCostBreakdown(product);
      const costPrice = Number(product.costPrice ?? 0);
      return { costPrice, costBreakdown, actualCost: landedCost(costPrice, costBreakdown) };
    };

    if (variantId) {
      const variant = await prisma.productVariant.findUnique({
        where: { id: variantId },
        include: {
          ...variantInclude,
          product: { include: { category: true, manufacturer: true, variants: { where: { deletedAt: null }, select: { id: true } } } },
        },
      });
      if (!variant || variant.deletedAt || variant.product.deletedAt) throw new ApiError(404, 'Variant not found.', 'VARIANT_NOT_FOUND');

      const balance = variant.balance;
      const onHand = balance?.onHand ?? 0;
      const reserved = balance?.reserved ?? 0;
      const available = onHand - reserved;
      const reorderLevel = variant.reorderLevel;
      let stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock' = 'in_stock';
      if (available <= 0) stockStatus = 'out_of_stock';
      else if (available <= reorderLevel) stockStatus = 'low_stock';

      const [lastMovement, recentSalesAgg, incomingAgg] = await Promise.all([
        prisma.inventoryMovement.findFirst({
          where: { variantId: variant.id },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true, type: true },
        }),
        prisma.orderItem.aggregate({
          _sum: { quantity: true },
          where: {
            variantId: variant.id,
            order: { orderDate: { gte: new Date(Date.now() - SALES_PERIOD_DAYS * 24 * 60 * 60 * 1000) }, status: { not: 'CANCELLED' } },
          },
        }),
        prisma.purchaseOrderItem.aggregate({
          _sum: { quantity: true, receivedQty: true },
          where: {
            variantId: variant.id,
            purchaseOrder: { status: { in: ['APPROVED', 'PARTIALLY_RECEIVED'] } },
          },
        }),
      ]);

      const incoming = Math.max(0, (incomingAgg._sum.quantity ?? 0) - (incomingAgg._sum.receivedQty ?? 0));

      const payload = {
        kind: 'variant' as const,
        product: {
          id: variant.product.id,
          productCode: variant.product.productCode,
          aliasName: variant.product.aliasName,
          name: variant.product.name,
          designCode: variant.product.designCode,
          category: variant.product.category.name,
          brand: variant.product.brand,
          manufacturer: variant.product.manufacturer?.name ?? null,
          status: variant.product.isActive ? 'Active' : 'Inactive',
          imageUrl: variant.product.imageUrl,
          hsnCode: variant.product.hsnCode,
          gstRate: Number(variant.product.gstRate),
          sellingPrice: Number(variant.product.sellingPrice),
          mrp: Number(variant.product.mrp),
          variantCount: variant.product.variants.length,
          ...costFields(variant.product),
        },
        variant: {
          id: variant.id,
          sku: variant.sku,
          barcodeValue: variant.barcodeValue,
          gtin: variant.gtin,
          colour: variant.colour.name,
          size: variant.size.label,
          imageUrl: variant.imageUrl ?? variant.product.imageUrl,
          sellingPrice: Number(variant.sellingPrice),
          mrp: variant.mrp === null ? null : Number(variant.mrp),
          reorderLevel: variant.reorderLevel,
          reorderEnabled: variant.reorderEnabled,
          discontinued: variant.discontinued,
          isActive: variant.isActive,
          location: formatLocation(variant.location),
          preferredSupplier: canViewSupplier ? (variant.preferredSupplier?.name ?? null) : null,
          onHand,
          reserved,
          available,
          damaged: balance?.damaged ?? 0,
          totalReceived: balance?.totalReceived ?? 0,
          totalSold: balance?.totalSold ?? 0,
          totalReturned: balance?.totalReturned ?? 0,
          incoming,
          stockStatus,
          lastMovementAt: lastMovement?.createdAt ?? null,
          lastMovementType: lastMovement?.type ?? null,
          ...(canViewCost ? { costPrice: Number(variant.costPrice), unitCost: variant.unitCost === null ? null : Number(variant.unitCost) } : {}),
        },
        recentSales: {
          quantity: recentSalesAgg._sum.quantity ?? 0,
          periodDays: SALES_PERIOD_DAYS,
        },
        permissions: { cost: canViewCost, supplier: canViewSupplier },
      };
      return NextResponse.json(serialize(payload));
    }

    // productId path
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: {
        category: true,
        manufacturer: true,
        variants: { where: { deletedAt: null }, include: { balance: true, location: { include: { warehouse: true } } } },
      },
    });
    if (!product || product.deletedAt) throw new ApiError(404, 'Product not found.', 'PRODUCT_NOT_FOUND');

    const totalStock = product.variants.reduce((s, v) => s + (v.balance?.onHand ?? 0), 0);
    const availableStock = product.variants.reduce((s, v) => s + ((v.balance?.onHand ?? 0) - (v.balance?.reserved ?? 0)), 0);
    const reorderLevel = product.variants.length ? Math.min(...product.variants.map((v) => v.reorderLevel)) : 0;
    let stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock' = 'in_stock';
    if (availableStock <= 0) stockStatus = 'out_of_stock';
    else if (availableStock <= reorderLevel) stockStatus = 'low_stock';

    // last movement across product variants
    const lastMovement = await prisma.inventoryMovement.findFirst({
      where: { variant: { productId: product.id } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, type: true },
    });

    // recent sales across product variants
    const recentSalesAgg = await prisma.orderItem.aggregate({
      _sum: { quantity: true },
      where: {
        variant: { productId: product.id },
        order: { orderDate: { gte: new Date(Date.now() - SALES_PERIOD_DAYS * 24 * 60 * 60 * 1000) }, status: { not: 'CANCELLED' } },
      },
    });

    const payload = {
      kind: 'product' as const,
      product: {
        id: product.id,
        productCode: product.productCode,
        aliasName: product.aliasName,
        name: product.name,
        designCode: product.designCode,
        category: product.category.name,
        brand: product.brand,
        manufacturer: product.manufacturer?.name ?? null,
        status: product.isActive ? 'Active' : 'Inactive',
        imageUrl: product.imageUrl,
        description: product.description,
        hsnCode: product.hsnCode,
        gstRate: Number(product.gstRate),
        sellingPrice: Number(product.sellingPrice),
        mrp: Number(product.mrp),
        variantCount: product.variants.length,
        activeVariantCount: product.variants.filter((v) => v.isActive).length,
        totalStock,
        availableStock,
        reorderLevel,
        stockStatus,
        lastMovementAt: lastMovement?.createdAt ?? null,
        lastMovementType: lastMovement?.type ?? null,
        ...costFields(product),
      },
      recentSales: {
        quantity: recentSalesAgg._sum.quantity ?? 0,
        periodDays: SALES_PERIOD_DAYS,
      },
      permissions: { cost: canViewCost, supplier: canViewSupplier },
    };
    return NextResponse.json(serialize(payload));
  } catch (error) {
    return jsonError(error);
  }
}
