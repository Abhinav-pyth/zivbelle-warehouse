import { prisma } from './db';

export interface StockReconciliationRow {
  variantId: string;
  sku: string | null;
  balanceOnHand: number;
  ledgerOnHand: number;
  balanceReserved: number;
  ledgerReserved: number;
  difference: number;
}

export interface StockReconciliationResult {
  ok: boolean;
  checkedBalances: number;
  checkedMovements: number;
  mismatches: StockReconciliationRow[];
  negativeBalances: { variantId: string; sku: string | null; onHand: number; reserved: number }[];
  generatedAt: string;
}

/**
 * Compare every stock balance with the sum of its inventory ledger entries.
 * This is a read-only check. It never changes stock or movements.
 */
export async function reconcileStockLedger(client: typeof prisma = prisma): Promise<StockReconciliationResult> {
  const [balances, sums] = await Promise.all([
    client.inventoryBalance.findMany({
      select: {
        variantId: true,
        onHand: true,
        reserved: true,
        variant: { select: { sku: true } },
      },
    }),
    client.inventoryMovement.groupBy({
      by: ['variantId'],
      _sum: { onHandDelta: true, reservedDelta: true },
      _count: { _all: true },
    }),
  ]);

  const ledger = new Map<string, { onHand: number; reserved: number; count: number }>();
  let checkedMovements = 0;
  for (const row of sums) {
    ledger.set(row.variantId, {
      onHand: Number(row._sum.onHandDelta ?? 0),
      reserved: Number(row._sum.reservedDelta ?? 0),
      count: Number(row._count?._all ?? 0),
    });
    checkedMovements += Number(row._count?._all ?? 0);
  }

  const mismatches: StockReconciliationRow[] = [];
  const negativeBalances: StockReconciliationResult['negativeBalances'] = [];
  const seen = new Set<string>();

  for (const balance of balances) {
    seen.add(balance.variantId);
    const ledgerRow = ledger.get(balance.variantId) ?? { onHand: 0, reserved: 0, count: 0 };
    const difference = balance.onHand - ledgerRow.onHand;
    if (difference !== 0 || balance.reserved !== ledgerRow.reserved) {
      mismatches.push({
        variantId: balance.variantId,
        sku: balance.variant?.sku ?? null,
        balanceOnHand: balance.onHand,
        ledgerOnHand: ledgerRow.onHand,
        balanceReserved: balance.reserved,
        ledgerReserved: ledgerRow.reserved,
        difference,
      });
    }
    if (balance.onHand < 0 || balance.reserved < 0 || balance.reserved > balance.onHand) {
      negativeBalances.push({
        variantId: balance.variantId,
        sku: balance.variant?.sku ?? null,
        onHand: balance.onHand,
        reserved: balance.reserved,
      });
    }
  }

  // Ledger entries without a balance row also need attention.
  for (const [variantId, row] of ledger.entries()) {
    if (seen.has(variantId)) continue;
    if (row.onHand !== 0 || row.reserved !== 0 || row.count > 0) {
      mismatches.push({
        variantId,
        sku: null,
        balanceOnHand: 0,
        ledgerOnHand: row.onHand,
        balanceReserved: 0,
        ledgerReserved: row.reserved,
        difference: -row.onHand,
      });
    }
  }

  return {
    ok: mismatches.length === 0 && negativeBalances.length === 0,
    checkedBalances: balances.length,
    checkedMovements,
    mismatches: mismatches.slice(0, 50),
    negativeBalances: negativeBalances.slice(0, 50),
    generatedAt: new Date().toISOString(),
  };
}
