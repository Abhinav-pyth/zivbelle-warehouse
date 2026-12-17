import { describe, expect, it } from 'vitest';
import {
  attachFlipkartCustomers,
  buildFlipkartCustomer,
  flipkartPayment,
  mergeFlipkartDrafts,
  normalizeFlipkartSearch,
  normalizeShipmentDetails,
} from '@/lib/flipkart-mapping';

describe('Flipkart order mapping', () => {
  it('groups order items by orderId, merges SKUs, maps COD/PREPAID and skips cancelled items', () => {
    // /v2/orders/search returns a top-level orderItems array; shipmentId lives on each item.
    const payload = {
      orderItems: [
        { orderItemId: 'A', orderId: 'ORD1', sku: 'SKU-A', quantity: 2, status: 'APPROVED', paymentType: 'COD', orderDate: '2026-12-15T10:00:00Z', shipmentId: 'SHIP1', priceComponents: { customerPrice: 650, shippingCharge: 40 } },
        { orderItemId: 'B', orderId: 'ORD1', sku: 'SKU-B', quantity: 1, status: 'CANCELLED', shipmentId: 'SHIP1', paymentType: 'COD' },
        { orderId: 'ORD2', sku: 'SKU-A', quantity: 1, status: 'APPROVED', paymentType: 'PREPAID', shipmentId: 'SHIP2', priceComponents: { totalPrice: 600, shippingCharge: 0 } },
      ],
      hasMore: false,
      nextPageUrl: null,
    };

    const result = normalizeFlipkartSearch(payload);
    expect(result.hasMore).toBe(false);
    expect(result.orders).toHaveLength(2);

    const first = result.orders.find((o) => o.externalOrderId === 'ORD1')!;
    expect(first.paymentStatus).toBe('COD');
    expect(first.paymentMethod).toBe('COD');
    expect(first.items).toEqual([{ sku: 'SKU-A', quantity: 2, unitPrice: 650 }]);
    expect(first.shippingCharges).toBe(40);
    expect(first.shipmentIds).toEqual(['SHIP1']);

    const second = result.orders.find((o) => o.externalOrderId === 'ORD2')!;
    expect(second.paymentStatus).toBe('PAID');
    expect(second.paymentMethod).toBe('PREPAID');
    expect(second.items).toEqual([{ sku: 'SKU-A', quantity: 1, unitPrice: 600 }]);
  });

  it('merges the same order across search pages', () => {
    const merged = mergeFlipkartDrafts([
      { externalOrderId: 'ORD1', paymentStatus: 'COD', paymentMethod: 'COD', items: [{ sku: 'SKU-A', quantity: 1 }], shippingCharges: 40, shipmentIds: ['SHIP1'] },
      { externalOrderId: 'ORD1', paymentStatus: 'COD', paymentMethod: 'COD', items: [{ sku: 'SKU-B', quantity: 2 }], shippingCharges: 30, shipmentIds: ['SHIP2'] },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].items).toHaveLength(2);
    expect(merged[0].shippingCharges).toBe(70);
    expect(merged[0].shipmentIds).toEqual(['SHIP1', 'SHIP2']);
  });

  it('builds the customer from the delivery address and leaves the phone empty when Flipkart hides it', () => {
    const { customer, error } = buildFlipkartCustomer({
      firstName: 'Priya',
      lastName: 'Sharma',
      addressLine1: '12 MG Road',
      city: 'Indore',
      stateName: 'Madhya Pradesh',
      pincode: '452001',
    });
    expect(error).toBeUndefined();
    expect(customer).toMatchObject({
      name: 'Priya Sharma',
      phone: '',
      addressLine1: '12 MG Road',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
    });
  });

  it('reports incomplete delivery addresses instead of inventing data', () => {
    const { customer, error } = buildFlipkartCustomer({
      firstName: 'Priya',
      addressLine1: '12 MG Road',
      city: 'Indore',
      stateName: 'Madhya Pradesh',
      pincode: '45200',
    });
    expect(customer).toBeUndefined();
    expect(error).toContain('incomplete');
  });

  it('attaches customers by shipment id and reports missing address', () => {
    const orders = [{ externalOrderId: 'ORD1', paymentStatus: 'COD' as const, paymentMethod: 'COD', items: [{ sku: 'SKU-A', quantity: 1 }], shipmentIds: ['SHIP1'] }];
    const details = normalizeShipmentDetails([{ shipmentId: 'SHIP1', deliveryAddress: { firstName: 'Priya', addressLine1: '12 MG Road', city: 'Indore', stateName: 'Madhya Pradesh', pincode: '452001' } }]);
    const attached = attachFlipkartCustomers(orders, details);
    expect(attached[0].customer?.name).toBe('Priya');
    expect(attached[0].error).toBeUndefined();

    const missing = attachFlipkartCustomers([{ ...orders[0], shipmentIds: ['SHIP2'] }], details);
    expect(missing[0].customer).toBeUndefined();
    expect(missing[0].error).toContain('delivery address');
  });

  it('maps payment types', () => {
    expect(flipkartPayment('COD')).toEqual({ paymentStatus: 'COD', paymentMethod: 'COD' });
    expect(flipkartPayment('PREPAID')).toEqual({ paymentStatus: 'PAID', paymentMethod: 'PREPAID' });
    expect(flipkartPayment('')).toEqual({ paymentStatus: 'PENDING', paymentMethod: null });
  });
});
