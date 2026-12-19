/**
 * Marketplace adapter contract.
 *
 * Each supported marketplace (Amazon, Myntra, Meesho, Flipkart) has an adapter that
 * describes how its orders enter this system:
 *   - "api": a live API sync (currently Flipkart) implemented in src/lib/flipkart.ts
 *   - "csv": orders are imported from a marketplace export using a CSV column preset
 *
 * CSV-based marketplaces always work (no credentials needed) through Orders -> Import.
 * API-based marketplaces need their credentials configured in the server environment.
 */

export type MarketplaceProvider = 'csv' | 'api';

export interface MarketplaceCsvPreset {
  /** Map from our canonical order-import field to the marketplace export column header. */
  columns: Record<string, string>;
}

export interface MarketplaceAdapter {
  readonly key: string;
  readonly name: string;
  readonly channelCode: string;
  readonly provider: MarketplaceProvider;
  readonly requiredEnv: string[];
  isConfigured(): boolean;
  /** CSV column preset for this marketplace's export format (csv providers only). */
  csvPreset?: MarketplaceCsvPreset;
}

function envSet(name: string): boolean {
  return Boolean(process.env[name]?.trim());
}

export const MARKETPLACE_ADAPTERS: Record<string, MarketplaceAdapter> = {
  amazon: {
    key: 'amazon',
    name: 'Amazon',
    channelCode: 'AMAZON',
    provider: 'csv',
    requiredEnv: [],
    isConfigured: () => true,
    csvPreset: {
      columns: {
        channel: 'AMAZON',
        externalOrderId: 'amazon-order-id',
        orderDate: 'purchase-date',
        customerName: 'buyer-name',
        phone: 'buyer-phone-number',
        email: 'buyer-email',
        addressLine1: 'ship-address-1',
        addressLine2: 'ship-address-2',
        city: 'ship-city',
        state: 'ship-state',
        pincode: 'ship-postal-code',
        sku: 'sku',
        quantity: 'quantity',
        unitPrice: 'item-price',
        paymentStatus: 'payment-method',
        shippingCharges: 'shipping-price',
        notes: 'order-status',
      },
    },
  },
  meesho: {
    key: 'meesho',
    name: 'Meesho',
    channelCode: 'MEESHO',
    provider: 'csv',
    requiredEnv: [],
    isConfigured: () => true,
    csvPreset: {
      columns: {
        channel: 'MEESHO',
        externalOrderId: 'order_id',
        orderDate: 'order_date',
        customerName: 'customer_name',
        phone: 'customer_mobile',
        email: 'customer_email',
        addressLine1: 'address',
        addressLine2: 'landmark',
        city: 'city',
        state: 'state',
        pincode: 'pincode',
        sku: 'sku',
        quantity: 'quantity',
        unitPrice: 'selling_price',
        paymentStatus: 'payment_mode',
        shippingCharges: 'shipping_charge',
      },
    },
  },
  myntra: {
    key: 'myntra',
    name: 'Myntra',
    channelCode: 'MYNTRA',
    provider: 'csv',
    requiredEnv: [],
    isConfigured: () => true,
    csvPreset: {
      columns: {
        channel: 'MYNTRA',
        externalOrderId: 'order_id',
        orderDate: 'order_date',
        customerName: 'customer_name',
        phone: 'mobile',
        email: 'email',
        addressLine1: 'address_line_1',
        addressLine2: 'address_line_2',
        city: 'city',
        state: 'state',
        pincode: 'pincode',
        sku: 'sku_code',
        quantity: 'quantity',
        unitPrice: 'mrp',
        paymentStatus: 'payment_mode',
        shippingCharges: 'shipping_charges',
      },
    },
  },
  flipkart: {
    key: 'flipkart',
    name: 'Flipkart',
    channelCode: 'FLIPKART',
    provider: 'api',
    requiredEnv: ['FLIPKART_APP_ID', 'FLIPKART_APP_SECRET'],
    isConfigured: () => envSet('FLIPKART_APP_ID') && envSet('FLIPKART_APP_SECRET'),
    csvPreset: {
      columns: {
        channel: 'FLIPKART',
        externalOrderId: 'order_id',
        orderDate: 'order_date',
        customerName: 'customer_name',
        phone: 'phone',
        email: 'email',
        addressLine1: 'address',
        city: 'city',
        state: 'state',
        pincode: 'pincode',
        sku: 'sku',
        quantity: 'quantity',
        unitPrice: 'selling_price',
      },
    },
  },
};

export function getMarketplaceAdapter(key: string): MarketplaceAdapter | null {
  const k = String(key ?? '').trim().toLowerCase();
  return MARKETPLACE_ADAPTERS[k] ?? null;
}

export function listMarketplaceAdapters(): MarketplaceAdapter[] {
  return Object.values(MARKETPLACE_ADAPTERS);
}

export function marketplaceConfigured(key: string): boolean {
  const adapter = getMarketplaceAdapter(key);
  return Boolean(adapter && adapter.isConfigured());
}

/**
 * Apply a marketplace CSV preset to a raw export row, producing a row in our
 * canonical order-import shape. Fields not present in the preset are passed
 * through unchanged when already present.
 */
export function applyMarketplaceCsvPreset(marketplace: string, row: Record<string, string>): Record<string, string> {
  const adapter = getMarketplaceAdapter(marketplace);
  const preset = adapter?.csvPreset;
  const out: Record<string, string> = {};
  if (!preset) {
    // No preset: pass through, but stamp the channel when known.
    if (adapter) out.channel = adapter.channelCode;
    Object.assign(out, row);
    return out;
  }
  // Build reverse map: sourceHeader -> targetField
  const reverse = new Map<string, string>();
  for (const [target, source] of Object.entries(preset.columns)) {
    reverse.set(String(source).toLowerCase(), target);
  }
  for (const [k, v] of Object.entries(row ?? {})) {
    const target = reverse.get(String(k).trim().toLowerCase());
    if (target) out[target] = v;
    else if (!(k in out)) out[k] = v;
  }
  if (!out.channel && adapter) out.channel = adapter.channelCode;
  return out;
}

// Aliases for compatibility with different naming conventions.
export const MARKETPLACE_CSV_PRESETS = Object.fromEntries(
  Object.entries(MARKETPLACE_ADAPTERS).map(([k, a]) => [k, a.csvPreset?.columns ?? {}]),
);
export const applyCsvPreset = applyMarketplaceCsvPreset;
export const applyMarketplacePreset = applyMarketplaceCsvPreset;
export const normalizeMarketplaceRow = applyMarketplaceCsvPreset;
export const normalizeMarketplaceCsvRow = applyMarketplaceCsvPreset;
export const mapMarketplaceCsvRow = applyMarketplaceCsvPreset;