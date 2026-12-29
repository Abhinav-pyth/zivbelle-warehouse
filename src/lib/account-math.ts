export const LEDGER_KINDS = ['INVESTMENT', 'RETURN', 'PROFIT_SHARE'] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const LEDGER_KIND_LABEL: Record<string, string> = {
  INVESTMENT: 'Investment',
  RETURN: 'Capital returned',
  PROFIT_SHARE: 'Profit share paid',
};

export const EXPENSE_CATEGORIES = ['STOCK', 'FURNITURE', 'OFFICE', 'MANUFACTURING', 'TRANSPORT', 'PACKAGING', 'BARCODE_SUPPLIES', 'OTHER'] as const;

export const SALES_MONEY_KINDS = ['INCOME', 'COURIER_FEE', 'REFUND'] as const;
export type SalesMoneyKind = (typeof SALES_MONEY_KINDS)[number];

export const SALES_MONEY_LABEL: Record<string, string> = {
  INCOME: 'Order income',
  COURIER_FEE: 'Courier fee',
  REFUND: 'Refund',
};

export interface SalesMoneyEntry {
  kind: string;
  amount: number;
  bankAccountId: string | null;
}

export interface BankFlowInput {
  openingBalance: number;
  accountId: string;
  investments: { kind: string; amount: number; bankAccountId: string | null }[];
  expenses: { amount: number; bankAccountId: string | null }[];
  transfers: { fromBankAccountId: string; toBankAccountId: string; amount: number }[];
  /** Order income, courier fees and refunds. Income adds money; the others subtract it. */
  sales?: SalesMoneyEntry[];
  /** COD money paid into the bank by a courier. Settled amounts add money. */
  cod?: { settledAmount: number; bankAccountId: string | null }[];
}

/** Money in and out of one bank account, and the closing balance. */
export function bankAccountBalance(input: BankFlowInput) {
  const { openingBalance, accountId, investments, expenses, transfers } = input;
  const sales = input.sales ?? [];
  const cod = input.cod ?? [];
  let moneyIn = 0;
  let moneyOut = 0;
  for (const i of investments) {
    if (i.bankAccountId !== accountId) continue;
    if (i.kind === 'INVESTMENT') moneyIn += i.amount;
    else moneyOut += i.amount;
  }
  for (const e of expenses) {
    if (e.bankAccountId === accountId) moneyOut += e.amount;
  }
  for (const s of sales) {
    if (s.bankAccountId !== accountId) continue;
    if (s.kind === 'INCOME') moneyIn += s.amount;
    else moneyOut += s.amount;
  }
  for (const t of transfers) {
    if (t.toBankAccountId === accountId) moneyIn += t.amount;
    if (t.fromBankAccountId === accountId) moneyOut += t.amount;
  }
  for (const c of cod) {
    if (c.bankAccountId === accountId) moneyIn += c.settledAmount;
  }
  return { openingBalance, moneyIn, moneyOut, balance: openingBalance + moneyIn - moneyOut };
}

export interface SalesMoneySummary {
  income: number;
  courierFees: number;
  refunds: number;
  /** Income minus courier fees and refunds. */
  net: number;
}

/** Totals for sales money: order income, courier fees paid and refunds paid. */
export function salesMoneySummary(entries: { kind: string; amount: number }[]): SalesMoneySummary {
  let income = 0;
  let courierFees = 0;
  let refunds = 0;
  for (const e of entries) {
    if (e.kind === 'INCOME') income += e.amount;
    else if (e.kind === 'COURIER_FEE') courierFees += e.amount;
    else if (e.kind === 'REFUND') refunds += e.amount;
  }
  return { income, courierFees, refunds, net: income - courierFees - refunds };
}

export interface CodSummaryRow {
  courier: string;
  collected: number;
  settled: number;
  pending: number;
}

/** COD money per courier: collected, settled to the bank, and still pending. */
export function codSummary(entries: { courier: string; collectedAmount: number; settledAmount: number }[]): CodSummaryRow[] {
  const map = new Map<string, CodSummaryRow>();
  for (const e of entries) {
    const row = map.get(e.courier) ?? { courier: e.courier, collected: 0, settled: 0, pending: 0 };
    row.collected += e.collectedAmount;
    row.settled += e.settledAmount;
    row.pending = row.collected - row.settled;
    map.set(e.courier, row);
  }
  return Array.from(map.values()).sort((a, b) => b.pending - a.pending);
}

export interface PartnerLedgerRow {
  partnerName: string;
  invested: number;
  returned: number;
  profitShare: number;
  /** Capital still held by the business for this partner: invested minus returned. */
  netCapital: number;
}

export function partnerLedger(investments: { partnerName: string; kind: string; amount: number }[]): PartnerLedgerRow[] {
  const map = new Map<string, PartnerLedgerRow>();
  for (const i of investments) {
    const row = map.get(i.partnerName) ?? { partnerName: i.partnerName, invested: 0, returned: 0, profitShare: 0, netCapital: 0 };
    if (i.kind === 'RETURN') row.returned += i.amount;
    else if (i.kind === 'PROFIT_SHARE') row.profitShare += i.amount;
    else row.invested += i.amount;
    row.netCapital = row.invested - row.returned;
    map.set(i.partnerName, row);
  }
  return Array.from(map.values()).sort((a, b) => b.netCapital - a.netCapital);
}
