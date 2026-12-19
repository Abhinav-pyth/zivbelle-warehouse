import { prisma } from './db';
import { ApiError } from './http';

export const DUE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Parse a YYYY-MM-DD date into UTC noon, so the same calendar day shows in every time zone. */
export function parseDueDate(value: string): Date {
  if (!DUE_DATE_PATTERN.test(value)) {
    throw new ApiError(422, 'Due date must use the YYYY-MM-DD format.', 'INVALID_DUE_DATE');
  }
  const date = new Date(`${value}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(422, 'Due date is not a valid date.', 'INVALID_DUE_DATE');
  }
  return date;
}

/** Format a stored due date as YYYY-MM-DD for date inputs and comparisons. */
export function dueDateInputValue(value: Date | string): string {
  return new Date(value).toISOString().slice(0, 10);
}

export function startOfTodayUtc(now = new Date()): Date {
  return new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
}

export function endOfTodayUtc(now = new Date()): Date {
  return new Date(`${now.toISOString().slice(0, 10)}T23:59:59.999Z`);
}

export interface CustomerListRow {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  city: string;
  state: string;
  orderCount: number;
  totalSpent: number;
  lastOrderDate: Date | null;
  createdAt: Date;
}

/** Lists customers with order count, total spent (cancelled orders excluded) and last order date. */
export async function listCustomers(search = ''): Promise<CustomerListRow[]> {
  const q = search.trim();
  const where = q
    ? {
        OR: [
          { name: { contains: q, mode: 'insensitive' as const } },
          { phone: { contains: q } },
          { email: { contains: q, mode: 'insensitive' as const } },
          { city: { contains: q, mode: 'insensitive' as const } },
        ],
      }
    : {};
  const customers = await prisma.customer.findMany({
    where,
    orderBy: { name: 'asc' },
    take: 200,
    include: { orders: { select: { status: true, totalAmount: true, orderDate: true } } },
  });
  return customers.map((c) => {
    const paid = c.orders.filter((o) => o.status !== 'CANCELLED');
    const totalSpent = paid.reduce((sum, o) => sum + Number(o.totalAmount), 0);
    const lastOrderDate = c.orders.reduce<Date | null>((last, o) => (!last || o.orderDate > last ? o.orderDate : last), null);
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      email: c.email,
      city: c.city,
      state: c.state,
      orderCount: c.orders.length,
      totalSpent: Math.round(totalSpent * 100) / 100,
      lastOrderDate,
      createdAt: c.createdAt,
    };
  });
}

/** Loads the Customer 360 view: profile, orders, returns, total spent, notes and follow-ups. */
export async function getCustomer360(id: string) {
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      orders: {
        orderBy: { orderDate: 'desc' },
        include: {
          channel: { select: { name: true, code: true } },
          _count: { select: { items: true } },
          returns: { select: { id: true, returnNumber: true, status: true, reason: true, createdAt: true } },
        },
      },
      followUps: {
        orderBy: [{ status: 'asc' }, { dueDate: 'asc' }],
        include: { createdBy: { select: { name: true } } },
      },
    },
  });
  if (!customer) return null;

  const activeOrders = customer.orders.filter((o) => o.status !== 'CANCELLED');
  const totalSpent = activeOrders.reduce((sum, o) => sum + Number(o.totalAmount), 0);
  const lastOrderDate = customer.orders.reduce<Date | null>((last, o) => (!last || o.orderDate > last ? o.orderDate : last), null);
  const returns = customer.orders
    .flatMap((o) =>
      o.returns.map((r) => ({
        id: r.id,
        returnNumber: r.returnNumber,
        status: r.status,
        reason: r.reason,
        createdAt: r.createdAt,
        orderId: o.id,
        orderNumber: o.orderNumber,
      })),
    )
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  return {
    customer,
    orders: customer.orders,
    returns,
    followUps: customer.followUps,
    summary: {
      orderCount: customer.orders.length,
      activeOrderCount: activeOrders.length,
      totalSpent: Math.round(totalSpent * 100) / 100,
      returnCount: returns.length,
      lastOrderDate,
    },
  };
}

export async function updateCustomerNotes(id: string, notes: string | null) {
  const existing = await prisma.customer.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw new ApiError(404, 'Customer not found.', 'CUSTOMER_NOT_FOUND');
  return prisma.customer.update({
    where: { id },
    data: { notes: notes?.trim() || null },
    select: { id: true, notes: true },
  });
}

export async function createFollowUp(input: { customerId: string; title: string; notes?: string | null; dueDate: string; createdById?: string | null }) {
  const customer = await prisma.customer.findUnique({ where: { id: input.customerId }, select: { id: true } });
  if (!customer) throw new ApiError(404, 'Customer not found.', 'CUSTOMER_NOT_FOUND');
  return prisma.customerFollowUp.create({
    data: {
      customerId: input.customerId,
      title: input.title.trim(),
      notes: input.notes?.trim() || null,
      dueDate: parseDueDate(input.dueDate),
      createdById: input.createdById ?? null,
    },
  });
}

export async function updateFollowUp(
  id: string,
  input: { title?: string; notes?: string | null; dueDate?: string; status?: 'OPEN' | 'DONE' },
) {
  const existing = await prisma.customerFollowUp.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, 'Follow-up not found.', 'FOLLOWUP_NOT_FOUND');
  return prisma.customerFollowUp.update({
    where: { id },
    data: {
      ...(input.title !== undefined ? { title: input.title.trim() } : {}),
      ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
      ...(input.dueDate !== undefined ? { dueDate: parseDueDate(input.dueDate) } : {}),
      ...(input.status !== undefined
        ? { status: input.status, completedAt: input.status === 'DONE' ? new Date() : null }
        : {}),
    },
  });
}

export async function deleteFollowUp(id: string) {
  const existing = await prisma.customerFollowUp.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, 'Follow-up not found.', 'FOLLOWUP_NOT_FOUND');
  await prisma.customerFollowUp.delete({ where: { id } });
  return existing;
}

/** Open follow-ups that are due today or overdue, oldest first, with the customer details. */
export async function getDueFollowUps(limit = 20, now = new Date()) {
  const end = endOfTodayUtc(now);
  const start = startOfTodayUtc(now);
  const [count, rows] = await Promise.all([
    prisma.customerFollowUp.count({ where: { status: 'OPEN', dueDate: { lte: end } } }),
    prisma.customerFollowUp.findMany({
      where: { status: 'OPEN', dueDate: { lte: end } },
      orderBy: { dueDate: 'asc' },
      take: limit,
      include: { customer: { select: { id: true, name: true, phone: true } } },
    }),
  ]);
  return {
    count,
    items: rows.map((row) => ({
      id: row.id,
      title: row.title,
      notes: row.notes,
      dueDate: row.dueDate.toISOString(),
      overdue: row.dueDate < start,
      customerId: row.customer.id,
      customerName: row.customer.name,
      customerPhone: row.customer.phone,
    })),
  };
}
