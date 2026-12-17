/**
 * Shipping provider adapter contract.
 *
 * Zivbelle does NOT invent AWB or tracking numbers. A courier label comes from:
 *   1. a PDF uploaded from the courier / shipping platform (implemented), or
 *   2. a configured provider adapter that calls the real courier API (contract below).
 *
 * To add a provider (for example Shiprocket):
 *   1. Implement ShippingProviderAdapter.
 *   2. Read credentials from environment variables or an encrypted IntegrationConfig row. Never hard-code them.
 *   3. Register the adapter in SHIPPING_ADAPTERS.
 *   4. Enable the matching IntegrationConfig only after the credentials pass a real authentication call.
 */

export interface ShipmentRequest {
  orderNumber: string;
  externalOrderId?: string | null;
  orderDate: string;
  paymentStatus: string;
  totalAmount: number;
  customer: { name: string; phone: string; email?: string | null; addressLine1: string; addressLine2?: string | null; city: string; state: string; pincode: string; country: string };
  items: { sku: string; name: string; quantity: number; unitPrice: number }[];
}

export interface ProviderShipment {
  courier: string;
  awbNumber: string;
  trackingStatus?: string;
  labelPdf?: Uint8Array;
}

export interface ShippingProviderAdapter {
  readonly key: string;
  readonly name: string;
  /** Required environment variable names, used only to show configuration status. */
  readonly requiredEnv: string[];
  isConfigured(): boolean;
  createShipment(request: ShipmentRequest): Promise<ProviderShipment>;
  fetchLabel?(awbNumber: string): Promise<Uint8Array>;
}

/**
 * Provider registry. CSV/marketplace labels and uploaded courier PDFs work without an adapter.
 * External courier adapters are added here only with a real, tested implementation.
 */
export const SHIPPING_ADAPTERS: Record<string, ShippingProviderAdapter> = {};

export function getShippingAdapter(key: string): ShippingProviderAdapter | null {
  return SHIPPING_ADAPTERS[key] ?? null;
}

export function providerConfigured(adapter: ShippingProviderAdapter) {
  return adapter.requiredEnv.every((name) => Boolean(process.env[name]));
}
