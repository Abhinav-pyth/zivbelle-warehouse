import type { RoleCode } from '@prisma/client';

export const PERMISSIONS = [
  'products.read',
  'products.write',
  'products.delete',
  'variants.write',
  'barcodes.generate',
  'qr.manage',
  'inventory.read',
  'inventory.receive',
  'inventory.stockout',
  'inventory.adjust',
  'inventory.count',
  'inventory.count.approve',
  'customers.read',
  'customers.write',
  'orders.read',
  'orders.write',
  'orders.pick',
  'orders.pack',
  'orders.dispatch',
  'orders.cancel',
  'returns.read',
  'returns.create',
  'returns.receive',
  'returns.inspect',
  'returns.restock',
  'shipping.read',
  'shipping.upload',
  'suppliers.read',
  'suppliers.write',
  'reorder.read',
  'reorder.manage',
  'purchase-orders.approve',
  'reports.read',
  'reports.financial',
  'users.manage',
  'settings.manage',
  'integrations.manage',
  'audit.read',
] as const;

export type PermissionCode = (typeof PERMISSIONS)[number];

export const ROLE_LABELS: Record<RoleCode, string> = {
  ADMIN: 'Administrator',
  WAREHOUSE_MANAGER: 'Warehouse Manager',
  WAREHOUSE_STAFF: 'Warehouse Staff',
  ACCOUNTANT: 'Accountant',
};

const STAFF: PermissionCode[] = [
  'products.read',
  'barcodes.generate',
  'inventory.read',
  'inventory.receive',
  'inventory.stockout',
  'inventory.count',
  'customers.read',
  'orders.read',
  'orders.pick',
  'orders.pack',
  'returns.read',
  'returns.receive',
  'shipping.read',
  'shipping.upload',
  'suppliers.read',
  'reorder.read',
  'reports.read',
];

const MANAGER: PermissionCode[] = [
  ...STAFF,
  'products.write',
  'variants.write',
  'inventory.adjust',
  'inventory.count.approve',
  'customers.write',
  'orders.write',
  'orders.dispatch',
  'orders.cancel',
  'returns.create',
  'returns.inspect',
  'returns.restock',
  'suppliers.write',
  'reorder.manage',
  'purchase-orders.approve',
  'reports.financial',
  'qr.manage',
];

export const ROLE_PERMISSIONS: Record<RoleCode, PermissionCode[]> = {
  ADMIN: [...PERMISSIONS],
  WAREHOUSE_MANAGER: MANAGER,
  WAREHOUSE_STAFF: STAFF,
  ACCOUNTANT: ['reports.read', 'reports.financial', 'customers.read', 'orders.read', 'returns.read', 'suppliers.read'],
};

export function can(role: RoleCode | undefined | null, permission: PermissionCode) {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function permissionsFor(role: RoleCode) {
  return ROLE_PERMISSIONS[role];
}
