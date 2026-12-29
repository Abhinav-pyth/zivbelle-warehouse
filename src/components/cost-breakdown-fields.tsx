'use client';

import { Field, Input } from '@/components/ui/form';
import { COST_COMPONENTS, costBreakdownTotal, landedCost, readCostBreakdown, roundMoney, type CostComponentKey } from '@/lib/cost-breakdown';
import { formatCurrency } from '@/lib/utils';

export type CostBreakdownStrings = Record<CostComponentKey, string>;

/** Input values for the cost fields. Missing or zero values become an empty string. */
export function costBreakdownStrings(input: Partial<Record<CostComponentKey, number | null | undefined>> = {}): CostBreakdownStrings {
  return Object.fromEntries(COST_COMPONENTS.map(({ key }) => {
    const value = input[key];
    return [key, value && value > 0 ? String(value) : ''];
  })) as CostBreakdownStrings;
}

/** Input grid for the extra cost parts, with a live total and per-unit landed cost. */
export function CostBreakdownFields({
  values,
  onChange,
  baseCost,
  units = 1,
  summaryLabel = 'Actual cost',
  idPrefix,
}: {
  values: Partial<Record<CostComponentKey, string>>;
  onChange: (key: CostComponentKey, value: string) => void;
  baseCost: number;
  units?: number;
  summaryLabel?: string;
  idPrefix: string;
}) {
  const costs = readCostBreakdown(values);
  const breakdown = costBreakdownTotal(costs);
  const total = landedCost(baseCost, costs);
  const safeUnits = Number.isFinite(units) && units > 0 ? units : 1;
  const perUnit = roundMoney(total / safeUnits);

  return (
    <fieldset className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-4">
      <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-neutral-600">Cost breakdown (₹)</legend>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {COST_COMPONENTS.map(({ key, label }) => (
          <Field key={key} label={label} htmlFor={`${idPrefix}-${key}`}>
            <Input
              id={`${idPrefix}-${key}`}
              type="number"
              min="0"
              step="0.01"
              value={values[key] ?? ''}
              onChange={(e) => onChange(key, e.target.value)}
              placeholder="0.00"
            />
          </Field>
        ))}
      </div>
      <p className="mt-3 text-sm text-neutral-600">
        Extra cost total <strong className="text-ink">{formatCurrency(breakdown)}</strong>
        {' · '}{summaryLabel} <strong className="text-ink">{formatCurrency(total)}</strong>
        {safeUnits > 1 ? <> · Per unit <strong className="text-ink">{formatCurrency(perUnit)}</strong></> : null}
      </p>
    </fieldset>
  );
}
