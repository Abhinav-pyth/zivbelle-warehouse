import { Prisma } from '@prisma/client';
type OrderStatus = string;
import { prisma } from './db';
import { deleteFileAsset } from './file-assets';
import { ApiError } from './http';
import { applyMovement, lockBalance, moveLockedBalance, TX_OPTIONS } from './inventory';
import { nextDocumentNumber } from './numbering';
import { claimScanKey } from './scan-idempotency';
import type { SessionUser } from './auth';
import { INDIAN_MOBILE_ERROR, isValidEmail, isValidIndianMobile, isValidPinCode, normalizeIndianPhone } from './validation';

export const ORDER_STATUSES: OrderStatus[] = [
  'NEW', 'CONFIRMED', 'PICKING', 'PICKED', 'PACKING', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED',
];

export const orderInclude = {
  channel: true,
  customer: true,
  createdBy: { select: { id: true, name: true } },
  packedBy: { select: { id: true, name: true } },
  items: {
    orderBy: { createdAt: 'asc' },
    include: {
      variant: {
        include: {
          product: { select: { id: true, name: true, designCode: true, hsnCode: true, gstRate: true } },
          colour: { select: { name: true } },
          size: { select: { label: true } },
          location: { include: { warehouse: { select: { code: true, name: true } } } },
        },
      },
    },
  },
  shipments: {
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, courier: true, awbNumber: true, trackingStatus: true, createdAt: true,
      labelFileName: true, labelSizeBytes: true, labelUploadedAt: true,
    },
  },
  returns: { select: { id: true, returnNumber: true, status: true, createdAt: true } },
} satisfies Prisma.OrderInclude;

export type OrderDetail = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export async function getOrderById(id: string) {
  return prisma.order.findUnique({ where: { id }, include: orderInclude });
}

export interface CreateOrderInput {
  channelCode?: string;
  channelId?: string;
  externalOrderId?: string | null;
  orderDate?: string | Date | null;
  paymentStatus?: 'PENDING' | 'PAID' | 'COD' | 'FAILED' | 'REFUNDED';
  paymentMethod?: string | null;
  customer: {
    name: string;
    phone: string;
    email?: string | null;
    addressLine1: string;
    addressLine2?: string | null;
    city: string;
    state: string;
    pincode: string;
    country?: string;
  };
  items: { variantId?: string; sku?: string; quantity: number; unitPrice?: number }[];
  shippingCharges?: number;
  discount?: number;
  notes?: string | null;
  idempotencyKey?: string | null;
  createdById?: string | null;
  /** Marketplace and bulk imports can arrive without a phone number. Manual and website orders require it. */
  allowMissingPhone?: boolean;
  /** Only an authorized administrator can discount more than the eligible order subtotal. */
  allowDiscountOverride?: boolean;
}

function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return new Prisma.Decimal(value.toFixed(2));
}

export async function createOrder(input: CreateOrderInput) {
  if (!input.items?.length) throw new ApiError(422, 'An order needs at least one item.', 'EMPTY_ORDER');
  // Customer and shipping details are checked again on the server, whatever the form sent.
  const customerName = String(input.customer?.name ?? '').trim();
  if (customerName.length < 2) throw new ApiError(422, 'Customer name is required.', 'INVALID_CUSTOMER_NAME');
  const rawPhone = String(input.customer?.phone ?? '').trim();
  let phone = '';
  if (rawPhone) {
    if (!isValidIndianMobile(rawPhone)) throw new ApiError(422, `Customer mobile: ${INDIAN_MOBILE_ERROR}`, 'INVALID_PHONE');
    phone = normalizeIndianPhone(rawPhone);
  } else if (!input.allowMissingPhone) {
    throw new ApiError(422, 'Customer mobile number is required.', 'INVALID_PHONE');
  }
  const emailText = String(input.customer?.email ?? '').trim();
  if (emailText && !isValidEmail(emailText)) throw new ApiError(422, 'Enter a valid customer email address.', 'INVALID_EMAIL');
  const addressLine1 = String(input.customer?.addressLine1 ?? '').trim();
  if (addressLine1.length < 3) throw new ApiError(422, 'Shipping address is required.', 'INVALID_ADDRESS');
  const city = String(input.customer?.city ?? '').trim();
  if (city.length < 2) throw new ApiError(422, 'Shipping city is required.', 'INVALID_ADDRESS');
  const state = String(input.customer?.state ?? '').trim();
  if (state.length < 2) throw new ApiError(422, 'Shipping state is required.', 'INVALID_ADDRESS');
  const pincode = String(input.customer?.pincode ?? '').trim();
  if (!isValidPinCode(pincode)) throw new ApiError(422, 'Shipping PIN code must be exactly 6 digits.', 'INVALID_PINCODE');
  if (input.idempotencyKey) {
    const existing = await prisma.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) throw new ApiError(409, `Duplicate request: order ${existing.orderNumber} already exists.`, 'DUPLICATE_ORDER', { orderId: existing.id, orderNumber: existing.orderNumber });
  }
  const channel = input.channelId
    ? await prisma.salesChannel.findUnique({ where: { id: input.channelId } })
    : await prisma.salesChannel.findUnique({ where: { code: (input.channelCode ?? 'WEBSITE').toUpperCase() } });
  if (!channel || !channel.isActive) throw new ApiError(422, 'Select a valid, active sales channel.', 'INVALID_CHANNEL');
  const externalOrderId = input.externalOrderId?.trim() || null;
  if (channel.requiresExternalId && !externalOrderId) {
    throw new ApiError(422, `${channel.name} orders need an external marketplace order ID.`, 'EXTERNAL_ID_REQUIRED');
  }
  if (externalOrderId) {
    const dup = await prisma.order.findUnique({ where: { channelId_externalOrderId: { channelId: channel.id, externalOrderId } } });
    if (dup) throw new ApiError(409, `Order ${externalOrderId} already exists for ${channel.name} (${dup.orderNumber}).`, 'DUPLICATE_ORDER', { orderId: dup.id });
  }

  // Resolve variants and merge duplicate SKUs
  type Line = { variantId: string; quantity: number; unitPrice?: number; sku?: string };
  const lines = new Map<string, Line>();
  for (const item of input.items) {
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) throw new ApiError(422, 'Item quantity must be a positive whole number.', 'INVALID_QUANTITY');
    const variant = item.variantId
      ? await prisma.productVariant.findUnique({ where: { id: item.variantId }, include: { product: true } })
      : await prisma.productVariant.findFirst({
          where: { OR: [{ sku: (item.sku ?? '').trim().toUpperCase() }, { barcodeValue: (item.sku ?? '').trim() }] },
          include: { product: true },
        });
    if (!variant) throw new ApiError(422, `Product SKU not found: ${item.sku ?? item.variantId}`, 'VARIANT_NOT_FOUND');
    if (!variant.isActive || variant.deletedAt || !variant.product.isActive || variant.product.deletedAt) {
      throw new ApiError(422, `SKU ${variant.sku} is inactive and cannot be ordered.`, 'VARIANT_INACTIVE');
    }
    if (item.unitPrice !== undefined && item.unitPrice !== null) {
      const price = Number(item.unitPrice);
      if (!Number.isFinite(price) || price < 0) {
        throw new ApiError(422, `Enter a valid price for SKU ${variant.sku}.`, 'INVALID_PRICE');
      }
    }
    const existing = lines.get(variant.id);
    if (existing) existing.quantity += quantity;
    else lines.set(variant.id, { variantId: variant.id, quantity, unitPrice: item.unitPrice, sku: variant.sku });
  }
  const variantIds = [...lines.keys()];
  const variants = await prisma.productVariant.findMany({
    where: { id: { in: variantIds } },
    include: { product: { select: { name: true, hsnCode: true, gstRate: true } }, colour: { select: { name: true } }, size: { select: { label: true } } },
  });
  const variantMap = new Map(variants.map((v) => [v.id, v]));
  let subtotal = new Prisma.Decimal(0);
  const itemRows = [...lines.values()].map((line) => {
    const v = variantMap.get(line.variantId)!;
    const unitPrice = roundMoney(new Prisma.Decimal(Number.isFinite(line.unitPrice as number) && (line.unitPrice as number) >= 0 ? (line.unitPrice as number) : Number(v.sellingPrice)));
    const lineTotal = roundMoney(unitPrice.mul(line.quantity));
    subtotal = subtotal.add(lineTotal);
    return {
      variantId: v.id,
      skuSnapshot: v.sku,
      productNameSnapshot: v.product.name,
      variantLabelSnapshot: `${v.colour.name} / ${v.size.label}`,
      quantity: line.quantity,
      unitPrice,
      lineTotal,
    };
  });
  subtotal = roundMoney(subtotal);
  const shippingRaw = Number(input.shippingCharges ?? 0);
  if (!Number.isFinite(shippingRaw) || shippingRaw < 0) throw new ApiError(422, 'Shipping charges must be zero or more.', 'INVALID_SHIPPING');
  const discountRaw = Number(input.discount ?? 0);
  if (!Number.isFinite(discountRaw) || discountRaw < 0) throw new ApiError(422, 'Discount must be zero or more.', 'INVALID_DISCOUNT');
  const shipping = roundMoney(new Prisma.Decimal(shippingRaw));
  const discount = roundMoney(new Prisma.Decimal(discountRaw));
  // Maximum discount rule: the discount cannot be more than the eligible order subtotal.
  const maxDiscount = input.allowDiscountOverride ? subtotal.add(shipping) : subtotal;
  if (discount.greaterThan(maxDiscount)) {
    throw new ApiError(422, `Discount cannot be more than the eligible order value (Rs. ${maxDiscount.toFixed(2)}).`, 'INVALID_DISCOUNT');
  }
  const total = roundMoney(subtotal.add(shipping).sub(discount));
  if (total.lessThan(0)) throw new ApiError(422, 'Order total cannot be negative.', 'INVALID_DISCOUNT');
  const orderDate = input.orderDate ? new Date(input.orderDate) : new Date();
  if (Number.isNaN(orderDate.getTime())) throw new ApiError(422, 'Order date is invalid.', 'INVALID_DATE');

  return prisma.$transaction(async (tx) => {
    const orderNumber = await nextDocumentNumber(tx, 'ORD');
    const customerData = {
      name: customerName,
      phone,
      email: emailText.toLowerCase() || null,
      addressLine1,
      addressLine2: input.customer.addressLine2?.trim() || null,
      city,
      state,
      pincode,
      country: input.customer.country?.trim() || 'India',
    };
    // Reuse an existing customer with the same name and delivery address so repeat orders do not create duplicate records.
    const customer = await tx.customer.findFirst({
      where: {
        name: customerData.name,
        phone: customerData.phone,
        addressLine1: customerData.addressLine1,
        addressLine2: customerData.addressLine2,
        city: customerData.city,
        state: customerData.state,
        pincode: customerData.pincode,
        country: customerData.country,
      },
    }) ?? await tx.customer.create({ data: customerData });
    const order = await tx.order.create({
      data: {
        orderNumber,
        externalOrderId,
        channelId: channel.id,
        customerId: customer.id,
        orderDate,
        status: 'NEW',
        paymentStatus: input.paymentStatus ?? 'PENDING',
        paymentMethod: input.paymentMethod?.trim() || null,
        subtotal,
        shippingCharges: shipping,
        discount,
        totalAmount: total,
        notes: input.notes?.trim() || null,
        idempotencyKey: input.idempotencyKey?.trim() || null,
        createdById: input.createdById ?? null,
        items: { create: itemRows },
      },
      include: orderInclude,
    });
    return order;
  }, TX_OPTIONS);
}

export async function reserveOrder(orderId: string, user: SessionUser) {
  return prisma.$transaction(async (tx) => {
    // Lock the order row first so two concurrent reserve clicks cannot both see NEW.
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order) throw new ApiError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    if (order.status !== 'NEW') {
      throw new ApiError(409, `Only NEW orders can be reserved. This order is ${order.status}.`, 'INVALID_ORDER_STATUS');
    }
    const items = [...order.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
    for (const item of items) {
      const { warehouseId } = await lockBalance(tx, item.variantId);
      const fresh = await tx.inventoryBalance.findUniqueOrThrow({ where: { variantId: item.variantId } });
      const { variantId: _v, warehouseId: _w, ...rest } = {
        variantId: item.variantId,
        warehouseId,
        type: 'RESERVATION' as const,
        reservedDelta: item.quantity,
        reason: `Reserved for order ${order.orderNumber}`,
        referenceType: 'ORDER',
        referenceId: order.id,
        createdById: user.id,
        idempotencyKey: `RESERVE:${order.id}:${item.variantId}`,
      };
      // Reserve all-or-nothing: any shortage throws and rolls back prior reservations.
      await moveLockedBalance(tx, fresh, rest);
    }
    return tx.order.update({ where: { id: order.id }, data: { status: 'CONFIRMED' }, include: orderInclude });
  }, TX_OPTIONS);
}

function isSkuMatch(sku: string, item: { skuSnapshot: string; variant: { sku: string; barcodeValue: string } }) {
  const s = sku.trim();
  return [item.variant.sku, item.variant.barcodeValue, item.skuSnapshot].some((x) => x === s);
}

export async function pickOrderItem(orderId: string, sku: string, user: SessionUser, quantity = 1, idempotencyKey?: string | null) {
  const qty = Math.trunc(Number(quantity));
  if (!Number.isInteger(qty) || qty < 1) throw new ApiError(422, 'Quantity must be a whole number of at least 1.', 'INVALID_QUANTITY');
  return prisma.$transaction(async (tx) => {
    if (idempotencyKey) {
      const claimed = await claimScanKey(tx, `pick:${idempotencyKey}`, 'pick');
      if (!claimed) {
        const existing = await tx.order.findUnique({ where: { id: orderId }, include: orderInclude });
        if (existing) return existing;
      }
    }
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: { include: { variant: { select: { sku: true, barcodeValue: true } } } } },
    });
    if (!order) throw new ApiError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    if (!['CONFIRMED', 'PICKING'].includes(order.status)) {
      throw new ApiError(409, `Scanning for picking is not allowed while the order is ${order.status}. Reserve the order first.`, 'INVALID_ORDER_STATUS');
    }
    const item = order.items.find((i) => isSkuMatch(sku, i));
    if (!item) {
      throw new ApiError(400, `Wrong product scanned: ${sku}. This SKU is not in order ${order.orderNumber}.`, 'WRONG_SKU');
    }
    if (item.pickedQty >= item.quantity) {
      throw new ApiError(409, `SKU ${item.variant.sku} is already fully picked (${item.pickedQty}/${item.quantity}).`, 'ALREADY_PICKED');
    }
    if (item.pickedQty + qty > item.quantity) {
      throw new ApiError(409, `Quantity exceeds the ordered quantity. Ordered ${item.quantity}, already picked ${item.pickedQty}.`, 'OVER_PICK');
    }
    await tx.orderItem.update({ where: { id: item.id }, data: { pickedQty: { increment: qty } } });
    const items = await tx.orderItem.findMany({ where: { orderId: order.id } });
    const allPicked = items.every((i) => i.pickedQty >= i.quantity);
    return tx.order.update({
      where: { id: order.id },
      data: { status: allPicked ? 'PICKED' : 'PICKING' },
      include: orderInclude,
    });
  }, TX_OPTIONS);
}

export async function packOrderItem(orderId: string, sku: string, user: SessionUser, quantity = 1, idempotencyKey?: string | null) {
  const qty = Math.trunc(Number(quantity));
  if (!Number.isInteger(qty) || qty < 1) throw new ApiError(422, 'Quantity must be a whole number of at least 1.', 'INVALID_QUANTITY');
  return prisma.$transaction(async (tx) => {
    if (idempotencyKey) {
      const claimed = await claimScanKey(tx, `pack:${idempotencyKey}`, 'pack');
      if (!claimed) {
        const existing = await tx.order.findUnique({ where: { id: orderId }, include: orderInclude });
        if (existing) return existing;
      }
    }
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: { include: { variant: { select: { sku: true, barcodeValue: true } } } } },
    });
    if (!order) throw new ApiError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    if (!['PICKED', 'PACKING'].includes(order.status)) {
      throw new ApiError(409, `Scanning for packing is not allowed while the order is ${order.status}. Complete picking first.`, 'INVALID_ORDER_STATUS');
    }
    const item = order.items.find((i) => isSkuMatch(sku, i));
    if (!item) {
      throw new ApiError(400, `Wrong product scanned: ${sku}. This SKU is not in order ${order.orderNumber}.`, 'WRONG_SKU');
    }
    if (item.packedQty >= item.quantity) {
      throw new ApiError(409, `SKU ${item.variant.sku} is already fully packed (${item.packedQty}/${item.quantity}).`, 'ALREADY_PACKED');
    }
    if (item.packedQty + qty > item.quantity) {
      throw new ApiError(409, `Quantity exceeds the ordered quantity. Ordered ${item.quantity}, already packed ${item.packedQty}.`, 'OVER_PACK');
    }
    await tx.orderItem.update({ where: { id: item.id }, data: { packedQty: { increment: qty } } });
    const items = await tx.orderItem.findMany({ where: { orderId: order.id } });
    const allPacked = items.every((i) => i.packedQty >= i.quantity);
    return tx.order.update({
      where: { id: order.id },
      data: allPacked
        ? { status: 'PACKED', packedById: user.id, packedAt: new Date() }
        : { status: 'PACKING' },
      include: orderInclude,
    });
  }, TX_OPTIONS);
}

export async function cancelOrder(orderId: string, user: SessionUser, reason?: string) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order) throw new ApiError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    if (['SHIPPED', 'DELIVERED'].includes(order.status)) {
      throw new ApiError(409, 'A shipped or delivered order cannot be cancelled here. Process a return instead.', 'INVALID_ORDER_STATUS');
    }
    if (order.status === 'CANCELLED') throw new ApiError(409, 'This order is already cancelled.', 'INVALID_ORDER_STATUS');
    if (order.status !== 'NEW') {
      const items = [...order.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
      for (const item of items) {
        await applyMovement(tx, {
          variantId: item.variantId,
          type: 'RELEASE',
          reservedDelta: -item.quantity,
          reason: `Order ${order.orderNumber} cancelled${reason ? `: ${reason}` : ''}`,
          referenceType: 'ORDER',
          referenceId: order.id,
          createdById: user.id,
          idempotencyKey: `RELEASE:${order.id}:${item.variantId}`,
        });
      }
    }
    return tx.order.update({
      where: { id: order.id },
      data: { status: 'CANCELLED', cancelledAt: new Date(), notes: order.notes },
      include: orderInclude,
    });
  }, TX_OPTIONS);
}

export async function dispatchOrder(orderId: string, input: { courier: string; awbNumber: string; trackingStatus?: string }, user: SessionUser) {
  const courier = input.courier.trim();
  const awbNumber = input.awbNumber.trim();
  if (courier.length < 2) throw new ApiError(422, 'Enter the courier name.', 'COURIER_REQUIRED');
  if (awbNumber.length < 4) throw new ApiError(422, 'Enter the real AWB / tracking number from the courier.', 'AWB_REQUIRED');
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true, shipments: true } });
    if (!order) throw new ApiError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    if (order.status !== 'PACKED') {
      throw new ApiError(409, `Only PACKED orders can be dispatched. This order is ${order.status}.`, 'INVALID_ORDER_STATUS');
    }
    const dupAwb = await tx.shipment.findFirst({ where: { awbNumber, NOT: { orderId: order.id } } });
    if (dupAwb) throw new ApiError(409, 'This AWB number is already linked to another order.', 'DUPLICATE_AWB');
    const items = [...order.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
    for (const item of items) {
      await applyMovement(tx, {
        variantId: item.variantId,
        type: 'SALE',
        onHandDelta: -item.quantity,
        reservedDelta: -item.quantity,
        reason: `Sale: order ${order.orderNumber}, ${courier}, AWB ${awbNumber}`,
        referenceType: 'ORDER',
        referenceId: order.id,
        createdById: user.id,
        idempotencyKey: `SALE:${order.id}:${item.variantId}`,
      });
    }
    await tx.shipment.create({
      data: { orderId: order.id, courier, awbNumber, trackingStatus: input.trackingStatus?.trim() || 'MANIFESTED' },
    });
    return tx.order.update({
      where: { id: order.id },
      data: { status: 'SHIPPED', courier, awbNumber, trackingStatus: input.trackingStatus?.trim() || 'MANIFESTED', dispatchedAt: new Date() },
      include: orderInclude,
    });
  }, TX_OPTIONS);
}

export async function markOrderDelivered(orderId: string, _user: SessionUser) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw new ApiError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    if (order.status !== 'SHIPPED') throw new ApiError(409, 'Only a shipped order can be marked delivered.', 'INVALID_ORDER_STATUS');
    await tx.shipment.updateMany({ where: { orderId: order.id }, data: { trackingStatus: 'DELIVERED' } });
    return tx.order.update({ where: { id: order.id }, data: { status: 'DELIVERED', trackingStatus: 'DELIVERED' }, include: orderInclude });
  }, TX_OPTIONS);
}

/** Create or update the shipment details entered by the user. No AWB is ever generated by the app. */
export async function saveShipmentDetails(orderId: string, input: { courier: string; awbNumber: string }, _user: SessionUser) {
  const courier = input.courier.trim();
  const awbNumber = input.awbNumber.trim();
  if (courier.length < 2) throw new ApiError(422, 'Enter the courier name.', 'COURIER_REQUIRED');
  if (awbNumber.length < 4) throw new ApiError(422, 'Enter the real AWB / tracking number from the courier.', 'AWB_REQUIRED');
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { shipments: { orderBy: { createdAt: 'desc' } } } });
    if (!order) throw new ApiError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    if (['CANCELLED'].includes(order.status)) throw new ApiError(409, 'A cancelled order cannot get a shipment.', 'INVALID_ORDER_STATUS');
    const dupAwb = await tx.shipment.findFirst({ where: { awbNumber, NOT: { orderId: order.id } } });
    if (dupAwb) throw new ApiError(409, 'This AWB number is already linked to another order.', 'DUPLICATE_AWB');
    const existing = order.shipments[0];
    if (existing) {
      const changed = existing.awbNumber !== awbNumber || existing.courier !== courier;
      if (changed && existing.labelFileAssetId) await deleteFileAsset(existing.labelFileAssetId);
      return tx.shipment.update({
        where: { id: existing.id },
        data: {
          courier,
          awbNumber,
          ...(changed
            ? {
                labelPdf: null, labelFileAssetId: null, labelFileName: null, labelMimeType: null, labelSizeBytes: null,
                labelUploadedAt: null, labelUploadedById: null,
              }
            : {}),
        },
      });
    }
    const shipment = await tx.shipment.create({ data: { orderId, courier, awbNumber, trackingStatus: 'PENDING' } });
    if (['SHIPPED', 'DELIVERED'].includes(order.status)) {
      await tx.order.update({ where: { id: orderId }, data: { courier, awbNumber } });
    }
    return shipment;
  }, TX_OPTIONS);
}
