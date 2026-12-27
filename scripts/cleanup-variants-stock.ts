import 'dotenv/config';
import { prisma } from '../src/lib/db';

// One-off production cleanup:
// 1. Delete all variants (and their stock rows) of the AIRA, RIVA and MIRA products.
// 2. Clear all stock balances and stock movements for every product.
// Set APPLY=1 to run the changes. Without it the script only reports counts.
const TARGET_CODES = ['ZB-FL-AIRA', 'ZB-FL-RIVA', 'ZB-FL-MIRA', 'ZVB-FL-001', 'ZVB-FL-002', 'ZVB-FL-003'];

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('STOP: DATABASE_URL is not set.');
    process.exit(1);
  }
  const apply = process.env.APPLY === '1';

  const products = await prisma.product.findMany({
    where: {
      OR: [
        { productCode: { in: TARGET_CODES } },
        { aliasName: { in: TARGET_CODES, mode: 'insensitive' } },
        { designCode: { in: ['AIRA', 'RIVA', 'MIRA'], mode: 'insensitive' } },
      ],
    },
    select: { id: true, productCode: true, name: true, designCode: true, aliasName: true, deletedAt: true },
  });
  const productIds = products.map((p) => p.id);
  const variants = await prisma.productVariant.findMany({
    where: { productId: { in: productIds } },
    select: { id: true, productId: true, sku: true },
  });
  const variantIds = variants.map((v) => v.id);

  const dependents = {
    barcodes: await prisma.barcode.count({ where: { variantId: { in: variantIds } } }),
    stockCountItems: await prisma.stockCountItem.count({ where: { variantId: { in: variantIds } } }),
    purchaseItems: await prisma.purchaseItem.count({ where: { variantId: { in: variantIds } } }),
    purchaseOrderItems: await prisma.purchaseOrderItem.count({ where: { variantId: { in: variantIds } } }),
    orderItems: await prisma.orderItem.count({ where: { variantId: { in: variantIds } } }),
    returnItems: await prisma.returnItem.count({ where: { variantId: { in: variantIds } } }),
  };
  const stock = {
    balances: await prisma.inventoryBalance.count(),
    movements: await prisma.inventoryMovement.count(),
    onHandSum: (await prisma.inventoryBalance.aggregate({ _sum: { onHand: true, reserved: true } }))._sum,
  };

  console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'}`);
  console.log(`Matched products (${products.length}):`);
  for (const p of products) {
    const count = variants.filter((v) => v.productId === p.id).length;
    console.log(`  - ${p.productCode} | ${p.name} | design=${p.designCode} | alias=${p.aliasName ?? '-'} | deletedAt=${p.deletedAt ?? '-'} | variants=${count}`);
  }
  console.log(`Total target variants: ${variants.length}`);
  console.log('Dependent rows for target variants:', JSON.stringify(dependents));
  console.log('All stock rows:', JSON.stringify(stock));

  const orderItems = await prisma.orderItem.findMany({
    where: { variantId: { in: variantIds } },
    select: { skuSnapshot: true, quantity: true, order: { select: { orderNumber: true, status: true } } },
  });
  if (orderItems.length > 0) {
    console.log('Order items using target variants:', JSON.stringify(orderItems));
  }
  const purchaseItems = await prisma.purchaseItem.findMany({
    where: { variantId: { in: variantIds } },
    select: {
      quantity: true,
      receivedQty: true,
      purchase: { select: { purchaseNumber: true, purchaseDate: true, totalAmount: true, _count: { select: { items: true } } } },
    },
  });
  for (const item of purchaseItems) {
    console.log(`Purchase ${item.purchase.purchaseNumber} | date=${item.purchase.purchaseDate.toISOString()} | total=${item.purchase.totalAmount} | items=${item.purchase._count.items} | variantQty=${item.quantity} received=${item.receivedQty}`);
  }
  const blocking = dependents.orderItems + dependents.returnItems + dependents.purchaseOrderItems;
  if (apply && blocking > 0) {
    console.error('STOP: target variants are used by orders, returns or purchase orders. Nothing was changed.');
    process.exit(1);
  }

  if (!apply) {
    console.log('Dry run only. Set APPLY=1 to delete.');
    return;
  }
  if (products.length === 0) {
    console.error('STOP: no matching products found. Nothing was changed.');
    process.exit(1);
  }

  const result = await prisma.$transaction(async (tx) => {
    // Clear all stock for every product.
    const movements = await tx.inventoryMovement.deleteMany({});
    const balances = await tx.inventoryBalance.deleteMany({});
    // Remove rows that block variant deletion.
    const barcodes = await tx.barcode.deleteMany({ where: { variantId: { in: variantIds } } });
    const countItems = await tx.stockCountItem.deleteMany({ where: { variantId: { in: variantIds } } });
    const targetPurchaseNumbers = purchaseItems.map((item) => item.purchase.purchaseNumber);
    const targetPurchaseIds = await tx.purchase.findMany({
      where: { purchaseNumber: { in: targetPurchaseNumbers } },
      select: { id: true },
    });
    const purchaseItemsDeleted = await tx.purchaseItem.deleteMany({ where: { variantId: { in: variantIds } } });
    // Delete purchases that this cleanup emptied, plus the two purchases emptied by the first run.
    const emptiedPurchaseIds = [
      ...targetPurchaseIds.map((p) => p.id),
      ...(await tx.purchase.findMany({
        where: { purchaseNumber: { in: ['ZB-PUR-20261227-0001', 'ZB-PUR-20261227-0002'] }, items: { none: {} } },
        select: { id: true },
      })).map((p) => p.id),
    ];
    const purchasesDeleted = await tx.purchase.deleteMany({
      where: {
        id: { in: emptiedPurchaseIds },
        OR: [{ items: { none: {} } }],
      },
    });
    const removedVariants = await tx.productVariant.deleteMany({ where: { id: { in: variantIds } } });
    return {
      movements: movements.count,
      balances: balances.count,
      barcodes: barcodes.count,
      stockCountItems: countItems.count,
      purchaseItems: purchaseItemsDeleted.count,
      purchases: purchasesDeleted.count,
      variants: removedVariants.count,
    };
  });
  console.log('Applied:', JSON.stringify(result));
  console.log('Remaining stock rows:', await prisma.inventoryBalance.count(), await prisma.inventoryMovement.count());
  console.log('Remaining variants of target products:', await prisma.productVariant.count({ where: { productId: { in: productIds } } }));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
