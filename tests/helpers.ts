import bcrypt from 'bcryptjs';
import type { Prisma, User } from '@prisma/client';
type RoleCode = string;
import { prisma } from '@/lib/db';
import { PERMISSIONS, ROLE_LABELS, ROLE_PERMISSIONS, type PermissionCode } from '@/lib/permissions';
import type { SessionUser } from '@/lib/auth';
import { createProduct } from '@/lib/products';
import { createOrder } from '@/lib/orders';

export interface Fixture {
  admin: SessionUser;
  manager: SessionUser;
  staff: SessionUser;
  users: Record<RoleCode, SessionUser>;
  categories: Record<string, { id: string; name: string; code: string }>;
  colours: Record<string, { id: string; name: string; code: string }>;
  sizes: Record<string, { id: string; label: string; sortOrder: number }>;
  warehouseId: string;
}

/** Empties every application table (never _prisma_migrations). Uses the test database only. */
export async function resetDatabase() {
  const isSqlite = (process.env.DATABASE_URL || '').startsWith('file:');
  if (isSqlite) {
    const { BACKUP_MODELS } = await import('@/lib/backup');
    const rows = await prisma.$queryRaw<{ name: string }[]>`
      SELECT name AS name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '_prisma_migrations'`;
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('PRAGMA defer_foreign_keys = ON');
      // The ledger triggers block deletes. Test cleanup removes them and adds them again.
      await tx.$executeRawUnsafe('DROP TRIGGER IF EXISTS "InventoryMovement_no_update"');
      await tx.$executeRawUnsafe('DROP TRIGGER IF EXISTS "InventoryMovement_no_delete"');
      for (const r of rows) {
        const tbl = r.name.replace(/"/g, '""');
        await tx.$executeRawUnsafe(`DELETE FROM "${tbl}"`);
      }
      await tx.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "InventoryMovement_no_update" BEFORE UPDATE ON "InventoryMovement" BEGIN SELECT RAISE(ABORT, 'InventoryMovement is append-only and cannot be updated'); END`);
      await tx.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "InventoryMovement_no_delete" BEFORE DELETE ON "InventoryMovement" BEGIN SELECT RAISE(ABORT, 'InventoryMovement is append-only and cannot be deleted'); END`);
    });
    return;
  }
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename AS tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"${t.tablename.replace(/"/g, '""')}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

function toSession(user: User, role: RoleCode): SessionUser {
  return { id: user.id, name: user.name, email: user.email, role, roleName: ROLE_LABELS[role] };
}

/** Seeds the minimum base data needed by the stock, order and return logic. */
export async function seedBase(): Promise<Fixture> {
  const permissions = new Map<string, string>();
  for (const code of PERMISSIONS) {
    const p = await prisma.permission.create({ data: { code, name: code } });
    permissions.set(code, p.id);
  }
  const roleDefs: { code: RoleCode; name: string }[] = [
    { code: 'ADMIN', name: ROLE_LABELS.ADMIN },
    { code: 'WAREHOUSE_MANAGER', name: ROLE_LABELS.WAREHOUSE_MANAGER },
    { code: 'WAREHOUSE_STAFF', name: ROLE_LABELS.WAREHOUSE_STAFF },
    { code: 'ACCOUNTANT', name: ROLE_LABELS.ACCOUNTANT },
  ];
  const roles = new Map<RoleCode, { id: string }>();
  for (const def of roleDefs) {
    const role = await prisma.role.create({ data: { code: def.code, name: def.name } });
    roles.set(def.code, role);
    const rows = ROLE_PERMISSIONS[def.code].map((perm: PermissionCode) => ({ roleId: role.id, permissionId: permissions.get(perm)! }));
    await prisma.rolePermission.createMany({ data: rows });
  }

  const passwordHash = bcrypt.hashSync('Test@12345', 4);
  const users = {} as Record<RoleCode, SessionUser>;
  for (const [role, email, name] of [
    ['ADMIN', 'admin@test.local', 'Test Admin'],
    ['WAREHOUSE_MANAGER', 'manager@test.local', 'Test Manager'],
    ['WAREHOUSE_STAFF', 'staff@test.local', 'Test Staff'],
    ['ACCOUNTANT', 'accountant@test.local', 'Test Accountant'],
  ] as const) {
    const user = await prisma.user.create({ data: { name, email, passwordHash, roleId: roles.get(role)!.id } });
    users[role] = toSession(user, role);
  }

  const warehouse = await prisma.warehouse.create({ data: { code: 'WH1', name: 'Indore Main Warehouse', address: 'Indore, MP' } });
  await prisma.warehouseLocation.create({ data: { warehouseId: warehouse.id, code: 'A1', description: 'Rack A1' } });

  await prisma.salesChannel.create({ data: { code: 'WEBSITE', name: 'Zivbelle Website', requiresExternalId: false } });
  await prisma.salesChannel.create({ data: { code: 'AMAZON', name: 'Amazon', requiresExternalId: true } });

  const categories: Fixture['categories'] = {};
  for (const [name, code] of [['Flats', 'FL'], ['Sneakers', 'SN'], ['Heels', 'HE']]) {
    categories[name] = await prisma.category.create({ data: { name, code }, select: { id: true, name: true, code: true } });
  }
  const colours: Fixture['colours'] = {};
  for (const [name, code] of [['Black', 'BLK'], ['Beige', 'BEG'], ['White', 'WHT'], ['Tan', 'TAN']]) {
    colours[name] = await prisma.colour.create({ data: { name, code }, select: { id: true, name: true, code: true } });
  }
  const sizes: Fixture['sizes'] = {};
  for (const n of [5, 6, 7, 8]) {
    sizes[`UK ${n}`] = await prisma.size.create({ data: { label: `UK ${n}`, sortOrder: n }, select: { id: true, label: true, sortOrder: true } });
  }

  return {
    admin: users.ADMIN,
    manager: users.WAREHOUSE_MANAGER,
    staff: users.WAREHOUSE_STAFF,
    users,
    categories,
    colours,
    sizes,
    warehouseId: warehouse.id,
  };
}

export interface TestVariantSpec {
  colour: string;
  size: string;
  openingStock?: number;
  sku?: string;
}

export interface CreatedTestProduct {
  productId: string;
  variants: (Awaited<ReturnType<typeof prisma.productVariant.findFirstOrThrow>> & { id: string; sku: string })[];
  variantByKey: Map<string, { id: string; sku: string }>;
}

/** Creates a product with variants through the real createProduct logic. */
export async function createTestProduct(
  fx: Fixture,
  opts: { designCode?: string; name?: string; category?: string; variants?: TestVariantSpec[] } = {},
) {
  const designCode = opts.designCode ?? '101';
  const category = opts.category ?? 'Flats';
  const variantsSpec = opts.variants ?? [{ colour: 'Black', size: 'UK 5', openingStock: 10 }];
  const product = await createProduct(
    {
      name: opts.name ?? `Test ${category} ${designCode}`,
      designCode,
      categoryId: fx.categories[category].id,
      costPrice: 300,
      sellingPrice: 799,
      mrp: 999,
      hsnCode: '6402',
      gstRate: 5,
      variants: variantsSpec.map((v) => ({
        colourId: fx.colours[v.colour].id,
        sizeId: fx.sizes[v.size].id,
        sku: v.sku,
        openingStock: v.openingStock ?? 0,
      })),
    },
    fx.admin,
  );
  const variants = await prisma.productVariant.findMany({ where: { productId: product.id }, orderBy: { sku: 'asc' } });
  const variantByKey = new Map<string, { id: string; sku: string }>();
  variants.forEach((v, i) => {
    const spec = variantsSpec[i];
    if (spec) variantByKey.set(`${spec.colour}|${spec.size}`, { id: v.id, sku: v.sku });
  });
  // Also expose a lookup by exact SKU.
  for (const v of variants) variantByKey.set(v.sku, { id: v.id, sku: v.sku });
  return { product, variants, variantByKey };
}

let orderCounter = 0;

/** Places an order through the real createOrder logic. */
export async function placeOrder(
  fx: Fixture,
  input: {
    items: { sku?: string; variantId?: string; quantity: number }[];
    channelCode?: string;
    externalOrderId?: string | null;
    idempotencyKey?: string | null;
    notes?: string | null;
  },
) {
  orderCounter += 1;
  return createOrder({
    channelCode: input.channelCode ?? 'WEBSITE',
    externalOrderId: input.externalOrderId ?? null,
    idempotencyKey: input.idempotencyKey ?? null,
    notes: input.notes ?? null,
    paymentStatus: 'COD',
    paymentMethod: 'COD',
    customer: {
      name: `Test Customer ${orderCounter}`,
      phone: `98765${String(10000 + orderCounter).slice(-5)}`,
      addressLine1: `${orderCounter} Test Road`,
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
    },
    items: input.items,
    createdById: fx.manager.id,
  });
}

export async function getBalance(variantId: string) {
  return prisma.inventoryBalance.findUniqueOrThrow({ where: { variantId } });
}

export async function countMovements(variantId: string, type?: string) {
  return prisma.inventoryMovement.count({ where: { variantId, ...(type ? { type } : {}) } });
}

/** Asserts that a call rejects with a specific ApiError code (and optional HTTP status). */
export async function expectApiError(fn: () => Promise<unknown>, code: string, status?: number) {
  let caught: unknown;
  try {
    await fn();
  } catch (error) {
    caught = error;
  }
  if (!caught) throw new Error(`Expected error ${code} but the call succeeded.`);
  const err = caught as { code?: string; status?: number; message?: string };
  if (err.code !== code) throw new Error(`Expected error code ${code} but got ${err.code ?? 'none'}: ${err.message}`);
  if (status !== undefined && err.status !== status) throw new Error(`Expected HTTP status ${status} but got ${err.status}: ${err.message}`);
  return err;
}
