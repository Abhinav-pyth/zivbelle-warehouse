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
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  return new Date(new Date(value).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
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

export interface CustomerListOptions {
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface CustomerListResult {
  items: CustomerListRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const ALLOWED_PAGE_SIZES = [25, 50, 100];

export function normalizePhone(value: string | null | undefined): string {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

/** Lists customers with database-side counts, totals, last order date, search and pagination. */
export async function listCustomers(
  searchOrOptions: string | CustomerListOptions = '',
  pageArg = 1,
  pageSizeArg = 25,
): Promise<CustomerListResult> {
  let search = '';
  let page = pageArg;
  let pageSize = pageSizeArg;

  if (typeof searchOrOptions === 'object' && searchOrOptions !== null) {
    search = searchOrOptions.search ?? '';
    page = searchOrOptions.page ?? page;
    pageSize = searchOrOptions.pageSize ?? pageSize;
  } else {
    search = searchOrOptions;
  }

  search = String(search ?? '').trim();
  page = Math.max(1, Number(page) || 1);
  const requestedSize = Number(pageSize) || 25;
  pageSize = ALLOWED_PAGE_SIZES.includes(requestedSize) ? requestedSize : Math.min(100, Math.max(1, requestedSize));

  const pattern = `%${search}%`;

  const offset = (page - 1) * pageSize;

  // Count and page run together. Order aggregates join only the customers on the page.
  const [countRows, rows] = await Promise.all([
    prisma.$queryRaw<Array<{ total: number }>>`
      SELECT COUNT(*)::int AS total
      FROM "Customer" c
      WHERE (
        ${search} = ''
        OR c.name ILIKE ${pattern}
        OR c.phone ILIKE ${pattern}
        OR c.email ILIKE ${pattern}
        OR c.city ILIKE ${pattern}
      )
    `,
    prisma.$queryRaw<Array<{
      id: string;
      name: string;
      phone: string;
      email: string | null;
      city: string;
      state: string;
      createdAt: Date;
      orderCount: number;
      totalSpent: number;
      lastOrderDate: Date | null;
    }>>`
      WITH page AS (
        SELECT c.id, c.name, c.phone, c.email, c.city, c.state, c."createdAt"
        FROM "Customer" c
        WHERE (
          ${search} = ''
          OR c.name ILIKE ${pattern}
          OR c.phone ILIKE ${pattern}
          OR c.email ILIKE ${pattern}
          OR c.city ILIKE ${pattern}
        )
        ORDER BY c.name ASC, c.id ASC
        OFFSET ${offset} LIMIT ${pageSize}
      )
      SELECT page.id, page.name, page.phone, page.email, page.city, page.state, page."createdAt",
        COUNT(o.id)::int AS "orderCount",
        COALESCE(SUM(o."totalAmount") FILTER (WHERE o.status <> 'CANCELLED'), 0)::float8 AS "totalSpent",
        MAX(o."orderDate") AS "lastOrderDate"
      FROM page
      LEFT JOIN "Order" o ON o."customerId" = page.id
      GROUP BY page.id, page.name, page.phone, page.email, page.city, page.state, page."createdAt"
      ORDER BY page.name ASC, page.id ASC
    `,
  ]);

  const total = Number(countRows[0]?.total ?? 0);

  const items: CustomerListRow[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    city: row.city,
    state: row.state,
    orderCount: Number(row.orderCount ?? 0),
    totalSpent: Math.round(Number(row.totalSpent ?? 0) * 100) / 100,
    lastOrderDate: row.lastOrderDate ? new Date(row.lastOrderDate) : null,
    createdAt: new Date(row.createdAt),
  }));

  const totalPages = pageSize > 0 ? Math.ceil(total / pageSize) : 0;

  return { items, total, page, pageSize, totalPages };
}

/** Finds customers that match the given phone or email. */
export async function findDuplicateCustomers(
  input: { name?: string | null; phone?: string | null; email?: string | null },
  excludeId?: string,
): Promise<CustomerListRow[]> {
  const normalizedPhone = normalizePhone(input.phone);
  const email = input.email?.trim().toLowerCase() || null;

  if (!normalizedPhone && !email) return [];

  const candidates = await prisma.customer.findMany({
    where: {
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
      OR: [
        ...(normalizedPhone ? [{ phone: { contains: normalizedPhone.slice(-4) } }] : []),
        ...(email ? [{ email: { equals: input.email?.trim() ?? '', mode: 'insensitive' as const } }] : []),
      ],
    },
    take: 100,
  });

  return candidates
    .filter((c) => {
      const phoneMatch = normalizedPhone ? normalizePhone(c.phone) === normalizedPhone : false;
      const emailMatch = email ? (c.email?.trim().toLowerCase() ?? null) === email : false;
      return phoneMatch || emailMatch;
    })
    .map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      email: c.email,
      city: c.city,
      state: c.state,
      orderCount: 0,
      totalSpent: 0,
      lastOrderDate: null,
      createdAt: c.createdAt,
    }));
}

export async function getCustomer360(id: string) {
  const customer = await prisma.customer.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      addressLine1: true,
      addressLine2: true,
      city: true,
      state: true,
      pincode: true,
      country: true,
      notes: true,
      createdAt: true,
      updatedAt: true,
      orders: {
        orderBy: { orderDate: 'desc' },
        select: {
          id: true,
          orderNumber: true,
          orderDate: true,
          status: true,
          paymentStatus: true,
          paymentMethod: true,
          subtotal: true,
          shippingCharges: true,
          discount: true,
          totalAmount: true,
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
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const todayIst = new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
  const end = new Date(`${todayIst}T23:59:59.999+05:30`);
  const start = new Date(`${todayIst}T00:00:00.000+05:30`);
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
