/** Extra cost parts added on top of the basic purchase cost of a product or purchase. */
export const COST_COMPONENTS = [
  { key: 'transportCost', label: 'Transport' },
  { key: 'transferCost', label: 'Transfer' },
  { key: 'boxCost', label: 'Box' },
  { key: 'polytheneCost', label: 'Polythene' },
  { key: 'paperCost', label: 'Paper' },
  { key: 'barcodePrinterCost', label: 'Barcode printer' },
  { key: 'barcodeReaderCost', label: 'Barcode reader' },
  { key: 'barcodePaperCost', label: 'Barcode paper' },
  { key: 'otherCost', label: 'Other expenses' },
] as const;

export type CostComponentKey = (typeof COST_COMPONENTS)[number]['key'];
export type CostBreakdown = Record<CostComponentKey, number>;

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** One cost part as a non-negative amount rounded to paise. Missing or invalid values become 0. */
function costPart(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) && n > 0 ? roundMoney(n) : 0;
}

/** Reads the cost breakdown keys from an object. Missing or invalid values become 0. */
export function readCostBreakdown(input: Partial<Record<CostComponentKey, unknown>>): CostBreakdown {
  return Object.fromEntries(COST_COMPONENTS.map(({ key }) => [key, costPart(input[key])])) as CostBreakdown;
}

/** Sum of all extra cost parts. */
export function costBreakdownTotal(input: Partial<Record<CostComponentKey, unknown>>): number {
  return roundMoney(COST_COMPONENTS.reduce((sum, { key }) => sum + costPart(input[key]), 0));
}

/** Basic cost plus all extra cost parts. */
export function landedCost(baseCost: number, breakdown: Partial<Record<CostComponentKey, unknown>>): number {
  const base = Number.isFinite(baseCost) && baseCost > 0 ? baseCost : 0;
  return roundMoney(base + costBreakdownTotal(breakdown));
}

/** How extra cost parts group into Accounts expense categories. */
export const COST_EXPENSE_GROUPS = [
  { category: 'TRANSPORT', label: 'Transport', keys: ['transportCost', 'transferCost'] },
  { category: 'PACKAGING', label: 'Packaging', keys: ['boxCost', 'polytheneCost', 'paperCost'] },
  { category: 'BARCODE_SUPPLIES', label: 'Barcode supplies', keys: ['barcodePrinterCost', 'barcodeReaderCost', 'barcodePaperCost'] },
  { category: 'OTHER', label: 'Other expenses', keys: ['otherCost'] },
] as const satisfies readonly { category: string; label: string; keys: readonly CostComponentKey[] }[];

/** Non-zero expense totals per category for a cost breakdown. */
export function costExpenseGroups(input: Partial<Record<CostComponentKey, unknown>>) {
  return COST_EXPENSE_GROUPS.map(({ category, label, keys }) => ({
    category,
    label,
    amount: roundMoney(keys.reduce((sum, key) => sum + costPart(input[key]), 0)),
  })).filter((group) => group.amount > 0);
}
