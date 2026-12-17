/**
 * Pure mapping helpers for Flipkart Seller API order responses.
 * No network or database access here so the mapping can be unit tested.
 */

export interface FlipkartPriceComponents {
  customerPrice?: number | string | null;
  totalPrice?: number | string | null;
  shippingCharge?: number | string | null;
}

export interface FlipkartOrderItem {
  orderId?: string;
  shipmentId?: string;
  sku?: string;
  quantity?: number | string;
  status?: string;
  paymentType?: string;
  orderDate?: string;
  priceComponents?: FlipkartPriceComponents;
}

export interface FlipkartSearchResponse {
  orderItems?: FlipkartOrderItem[];
  hasMore?: boolean;
  nextPageUrl?: string | null;
}

export interface FlipkartDeliveryAddress {
  firstName?: string | null;
  lastName?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  stateName?: string | null;
  state?: string | null;
  pincode?: string | null;
  contactNumber?: string | null;
}

export interface FlipkartShipmentDetails {
  shipmentId?: string;
  orderId?: string;
  deliveryAddress?: FlipkartDeliveryAddress | null;
  orderItems?: FlipkartOrderItem[];
}

export interface FlipkartOrderDraft {
  externalOrderId: string;
  orderDate?: string;
  paymentStatus: 'PENDING' | 'PAID' | 'COD';
  paymentMethod: string | null;
  items: { sku: string; quantity: number; unitPrice?: number }[];
  shippingCharges?: number;
  shipmentIds: string[];
}

export interface FlipkartCustomer {
  name: string;
  phone: string;
  email: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  pincode: string;
}

function toAmount(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function toQty(value: unknown): number {
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function flipkartPayment(paymentType?: string | null): { paymentStatus: 'PENDING' | 'PAID' | 'COD'; paymentMethod: string | null } {
  const p = (paymentType ?? '').trim().toUpperCase();
  if (p === 'COD') return { paymentStatus: 'COD', paymentMethod: 'COD' };
  if (p === 'PREPAID') return { paymentStatus: 'PAID', paymentMethod: 'PREPAID' };
  return { paymentStatus: 'PENDING', paymentMethod: p || null };
}

/** Turn one page of POST /sellers/v2/orders/search into order drafts. Cancelled / returned items are skipped. */
export function normalizeFlipkartSearch(payload: FlipkartSearchResponse | null | undefined): {
  orders: FlipkartOrderDraft[];
  hasMore: boolean;
  nextPageUrl: string | null;
} {
  const items = payload?.orderItems ?? [];
  const map = new Map<string, FlipkartOrderDraft>();
  for (const item of items) {
    const orderId = String(item.orderId ?? '').trim();
    const sku = String(item.sku ?? '').trim();
    if (!orderId || !sku) continue;
    const status = String(item.status ?? '').trim().toUpperCase();
    if (status === 'CANCELLED' || status === 'RETURNED' || status === 'RETURN_REQUESTED') continue;
    const quantity = toQty(item.quantity);
    if (!quantity) continue;

    let draft = map.get(orderId);
    if (!draft) {
      const pay = flipkartPayment(item.paymentType);
      draft = {
        externalOrderId: orderId,
        orderDate: item.orderDate ?? undefined,
        paymentStatus: pay.paymentStatus,
        paymentMethod: pay.paymentMethod,
        items: [],
        shippingCharges: 0,
        shipmentIds: [],
      };
      map.set(orderId, draft);
    }
    const price = item.priceComponents ?? {};
    const shippingCharge = toAmount(price.shippingCharge) ?? 0;
    // customerPrice is what the buyer paid per unit; otherwise derive it from the line total.
    const unitPrice = toAmount(price.customerPrice) ?? (() => {
      const total = toAmount(price.totalPrice);
      return total === undefined ? undefined : Math.max(0, (total - shippingCharge) / quantity);
    })();
    draft.items.push({ sku, quantity, ...(unitPrice !== undefined ? { unitPrice } : {}) });
    // shippingCharge is the delivery fee for the whole order item line, so it is added once.
    draft.shippingCharges = (draft.shippingCharges || 0) + shippingCharge;
    const shipmentId = String(item.shipmentId ?? '').trim();
    if (shipmentId && !draft.shipmentIds.includes(shipmentId)) draft.shipmentIds.push(shipmentId);
  }
  const nextPageUrl = payload?.nextPageUrl ?? null;
  return {
    orders: [...map.values()],
    hasMore: payload?.hasMore ?? Boolean(nextPageUrl),
    nextPageUrl: nextPageUrl || null,
  };
}

/** Merge order drafts across search pages. One Flipkart order can span pages when it has many items. */
export function mergeFlipkartDrafts(drafts: FlipkartOrderDraft[]): FlipkartOrderDraft[] {
  const map = new Map<string, FlipkartOrderDraft>();
  for (const draft of drafts) {
    const existing = map.get(draft.externalOrderId);
    if (!existing) {
      map.set(draft.externalOrderId, { ...draft, items: [...draft.items], shipmentIds: [...draft.shipmentIds] });
      continue;
    }
    existing.items.push(...draft.items);
    existing.shippingCharges = (existing.shippingCharges || 0) + (draft.shippingCharges || 0);
    for (const id of draft.shipmentIds) if (!existing.shipmentIds.includes(id)) existing.shipmentIds.push(id);
    if (!existing.orderDate && draft.orderDate) existing.orderDate = draft.orderDate;
  }
  return [...map.values()];
}

export function normalizeShipmentDetails(payload: unknown): FlipkartShipmentDetails[] {
  if (Array.isArray(payload)) return payload as FlipkartShipmentDetails[];
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as Record<string, unknown>;
  if (Array.isArray(obj.shipments)) return obj.shipments as FlipkartShipmentDetails[];
  if ('deliveryAddress' in obj || 'shipmentId' in obj) return [obj as FlipkartShipmentDetails];
  return [];
}

/** Build our customer record from a Flipkart delivery address. Missing data is reported, never invented. */
export function buildFlipkartCustomer(address: FlipkartDeliveryAddress | null | undefined): { customer?: FlipkartCustomer; error?: string } {
  if (!address) return { error: 'Flipkart did not return a delivery address for this order.' };
  const name = [address.firstName, address.lastName].map((s) => (s ?? '').trim()).filter(Boolean).join(' ') || 'Flipkart Customer';
  const rawAddressLine1 = (address.addressLine1 ?? '').trim();
  const rawAddressLine2 = (address.addressLine2 ?? '').trim();
  const addressLine1 = rawAddressLine1 || rawAddressLine2;
  const addressLine2 = rawAddressLine1 && rawAddressLine2 ? rawAddressLine2 : null;
  const city = (address.city ?? '').trim();
  const state = (address.stateName ?? address.state ?? '').trim();
  const pincode = (address.pincode ?? '').trim();
  if (!addressLine1 || !city || !state || !/^\d{6}$/.test(pincode)) {
    return { error: 'Flipkart delivery address is incomplete (address, city, state or 6-digit pincode missing).' };
  }
  return {
    customer: {
      name,
      // Flipkart shares the buyer contact number only for some shipments (for example self-ship).
      phone: (address.contactNumber ?? '').trim(),
      email: null,
      addressLine1,
      addressLine2,
      city,
      state,
      pincode,
    },
  };
}

export function attachFlipkartCustomers(
  orders: FlipkartOrderDraft[],
  details: FlipkartShipmentDetails[],
): { order: FlipkartOrderDraft; customer?: FlipkartCustomer; error?: string }[] {
  const byShipment = new Map<string, FlipkartDeliveryAddress>();
  for (const d of details) {
    if (d.shipmentId && d.deliveryAddress) byShipment.set(d.shipmentId, d.deliveryAddress);
  }
  return orders.map((order) => {
    let address: FlipkartDeliveryAddress | undefined;
    for (const id of order.shipmentIds) {
      const found = byShipment.get(id);
      if (found) {
        address = found;
        break;
      }
    }
    const { customer, error } = buildFlipkartCustomer(address);
    return { order, customer, error };
  });
}

/** Allowlist for next-page URLs returned by Flipkart so the server token is never sent to another host. */
export function isAllowedFlipkartUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'api.flipkart.net' || url.hostname.endsWith('.flipkart.net'));
  } catch {
    return false;
  }
}
