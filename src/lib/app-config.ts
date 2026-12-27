/** Shared app configuration types and helpers. This file has no server-only imports so the browser can use it too. */

export const MENU_GROUPS = [
  { key: 'home', label: 'Home' },
  { key: 'catalog', label: 'Catalog' },
  { key: 'warehouse', label: 'Warehouse' },
  { key: 'orders', label: 'Orders & Fulfilment' },
  { key: 'customers', label: 'Customers & CRM' },
  { key: 'finance', label: 'Finance' },
  { key: 'marketing', label: 'Brand & Marketing' },
  { key: 'reports', label: 'Reports' },
  { key: 'administration', label: 'Administration' },
] as const;
export type GroupKey = (typeof MENU_GROUPS)[number]['key'];

export const MENU_KEYS = [
  'dashboard', 'workspace', 'contacts', 'documents', 'gst-invoices', 'invoices',
  'products', 'manufacturers', 'variants', 'size-chart', 'barcodes', 'scanner', 'inventory', 'locations', 'stock-in', 'reorder-planner', 'purchase-orders',
  'qr-codes', 'assets',
  'orders', 'customers', 'picking', 'returns', 'returns-intelligence', 'shipping',
  'suppliers', 'accounts', 'reports',
  'printer', 'audit', 'settings', 'tutorial', 'system-health',
] as const;
export type MenuKey = (typeof MENU_KEYS)[number];

export interface MenuItemDef {
  key: MenuKey;
  group: GroupKey;
  label: string;
  href: string;
  permission?: string;
  adminOnly?: boolean;
}

export const MENU_ITEMS: MenuItemDef[] = [
  { key: 'dashboard', group: 'home', label: 'Dashboard', href: '/dashboard' },
  { key: 'workspace', group: 'warehouse', label: 'Warehouse Workspace', href: '/workspace', permission: 'inventory.read' },
  { key: 'products', group: 'catalog', label: 'Products', href: '/products', permission: 'products.read' },
  { key: 'variants', group: 'catalog', label: 'Product Variants', href: '/variants', permission: 'products.read' },
  { key: 'manufacturers', group: 'catalog', label: 'Manufacturers', href: '/manufacturers', permission: 'products.read' },
  { key: 'size-chart', group: 'catalog', label: 'Size Chart', href: '/size-chart', permission: 'products.read' },
  { key: 'barcodes', group: 'catalog', label: 'Barcode Generator', href: '/barcodes', permission: 'barcodes.generate' },
  { key: 'inventory', group: 'warehouse', label: 'Inventory', href: '/inventory', permission: 'inventory.read' },
  { key: 'locations', group: 'warehouse', label: 'Rack & Bin Locations', href: '/locations', permission: 'inventory.read' },
  { key: 'stock-in', group: 'warehouse', label: 'Purchase / Stock In', href: '/stock-in', permission: 'inventory.receive' },
  { key: 'reorder-planner', group: 'warehouse', label: 'Smart Reorder Planner', href: '/reorder-planner', permission: 'reorder.read' },
  { key: 'purchase-orders', group: 'warehouse', label: 'Purchase Orders', href: '/purchase-orders', permission: 'reorder.read' },
  { key: 'scanner', group: 'warehouse', label: 'Barcode Scanner', href: '/scanner', permission: 'products.read' },
  { key: 'orders', group: 'orders', label: 'Orders', href: '/orders', permission: 'orders.read' },
  { key: 'picking', group: 'orders', label: 'Picking & Packing', href: '/picking', permission: 'orders.read' },
  { key: 'returns', group: 'orders', label: 'Returns', href: '/returns', permission: 'returns.read' },
  { key: 'returns-intelligence', group: 'orders', label: 'Returns Intelligence', href: '/returns-intelligence', permission: 'returns.read' },
  { key: 'shipping', group: 'orders', label: 'Shipping Labels', href: '/shipping', permission: 'shipping.read' },
  { key: 'customers', group: 'customers', label: 'Customers', href: '/customers', permission: 'customers.read' },
  { key: 'contacts', group: 'customers', label: 'Important Contacts', href: '/contacts' },
  { key: 'invoices', group: 'finance', label: 'Sales Invoices', href: '/invoices', permission: 'reports.financial' },
  { key: 'gst-invoices', group: 'finance', label: 'GST Documents', href: '/gst-invoices' },
  { key: 'suppliers', group: 'finance', label: 'Suppliers', href: '/suppliers', permission: 'suppliers.read' },
  { key: 'accounts', group: 'finance', label: 'Accounts', href: '/accounts', permission: 'reports.financial' },
  { key: 'qr-codes', group: 'marketing', label: 'QR Code Studio', href: '/qr-codes', permission: 'qr.manage', adminOnly: true },
  { key: 'assets', group: 'marketing', label: 'Asset Library', href: '/assets', permission: 'qr.manage', adminOnly: true },
  { key: 'reports', group: 'reports', label: 'Reports', href: '/reports', permission: 'reports.read' },
  { key: 'documents', group: 'administration', label: 'Company Documents', href: '/documents' },
  { key: 'printer', group: 'administration', label: 'Printer Test', href: '/printer', permission: 'barcodes.generate' },
  { key: 'audit', group: 'administration', label: 'Audit Log', href: '/audit', permission: 'audit.read' },
  { key: 'tutorial', group: 'administration', label: 'Tutorial', href: '/tutorial' },
  { key: 'system-health', group: 'administration', label: 'System Health', href: '/system-health', permission: 'users.manage', adminOnly: true },
  { key: 'settings', group: 'administration', label: 'Users & Settings', href: '/settings', adminOnly: true },
];

export interface MenuItemConfig {
  label?: string;
  hidden?: boolean;
  order?: number;
}

export interface AppOptions {
  landingPath: string;
  showScanButton: boolean;
  backupAutoUpload: boolean;
  documentsMaxMb: number;
}

export interface AppConfig {
  appName: string;
  brandWord: string;
  brandInitials: string;
  brandTagline: string;
  footerNote: string;
  loginTitle: string;
  loginSubtitle: string;
  announcement: string;
  menu: Partial<Record<MenuKey, MenuItemConfig>>;
  groupLabels: Partial<Record<GroupKey, string>>;
  options: AppOptions;
}

export const CONFIG_LIMITS = {
  appName: 80, brandWord: 24, brandInitials: 3, brandTagline: 40, footerNote: 120,
  loginTitle: 160, loginSubtitle: 400, announcement: 300, menuLabel: 40, groupLabel: 30,
  documentsMaxMb: { min: 1, max: 50 },
};

export function defaultAppConfig(): AppConfig {
  return {
    appName: 'Zivbelle Inventory Manager',
    brandWord: 'ZIVBELLE',
    brandInitials: 'ZB',
    brandTagline: 'Inventory Manager',
    footerNote: '',
    loginTitle: 'Barcode to box. One simple flow.',
    loginSubtitle: 'Generate footwear barcode labels, scan stock in and out, pick and pack orders, and keep every unit accounted for.',
    announcement: '',
    menu: {},
    groupLabels: {},
    options: { landingPath: '/dashboard', showScanButton: true, backupAutoUpload: true, documentsMaxMb: 10 },
  };
}

function text(value: unknown, fallback: string, max: number): string {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, max);
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function intIn(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Merge a raw config patch over a base config. Bad fields and unknown menu keys are ignored. */
export function mergeAppConfig(base: AppConfig, patch: unknown): AppConfig {
  const p = (patch && typeof patch === 'object' ? patch : {}) as Record<string, unknown>;
  const next: AppConfig = {
    appName: text(p.appName, base.appName, CONFIG_LIMITS.appName) || base.appName,
    brandWord: text(p.brandWord, base.brandWord, CONFIG_LIMITS.brandWord) || base.brandWord,
    brandInitials: text(p.brandInitials, base.brandInitials, CONFIG_LIMITS.brandInitials).toUpperCase() || base.brandInitials,
    brandTagline: text(p.brandTagline, base.brandTagline, CONFIG_LIMITS.brandTagline),
    footerNote: text(p.footerNote, base.footerNote, CONFIG_LIMITS.footerNote),
    loginTitle: text(p.loginTitle, base.loginTitle, CONFIG_LIMITS.loginTitle) || base.loginTitle,
    loginSubtitle: text(p.loginSubtitle, base.loginSubtitle, CONFIG_LIMITS.loginSubtitle),
    announcement: text(p.announcement, base.announcement, CONFIG_LIMITS.announcement),
    menu: { ...base.menu },
    groupLabels: { ...base.groupLabels },
    options: { ...base.options },
  };

  const rawMenu = (p.menu && typeof p.menu === 'object' ? p.menu : {}) as Record<string, unknown>;
  for (const key of MENU_KEYS) {
    const entry = rawMenu[key];
    if (entry === undefined) continue;
    if (!entry || typeof entry !== 'object') { delete next.menu[key]; continue; }
    const e = entry as Record<string, unknown>;
    const current = next.menu[key] ?? {};
    const label = typeof e.label === 'string' ? e.label.trim().slice(0, CONFIG_LIMITS.menuLabel) : current.label;
    const hidden = key === 'dashboard' ? false : bool(e.hidden, current.hidden ?? false);
    const order = typeof e.order === 'number' && Number.isFinite(e.order) ? Math.min(999, Math.max(0, Math.round(e.order))) : current.order;
    const merged: MenuItemConfig = {};
    if (label) merged.label = label;
    if (hidden) merged.hidden = true;
    if (order !== undefined) merged.order = order;
    if (Object.keys(merged).length) next.menu[key] = merged;
    else delete next.menu[key];
  }

  const rawGroups = (p.groupLabels && typeof p.groupLabels === 'object' ? p.groupLabels : {}) as Record<string, unknown>;
  for (const group of MENU_GROUPS) {
    if (!(group.key in rawGroups)) continue;
    const label = typeof rawGroups[group.key] === 'string' ? String(rawGroups[group.key]).trim().slice(0, CONFIG_LIMITS.groupLabel) : '';
    if (label) next.groupLabels[group.key] = label;
    else delete next.groupLabels[group.key];
  }

  const rawOptions = (p.options && typeof p.options === 'object' ? p.options : {}) as Record<string, unknown>;
  const landing = typeof rawOptions.landingPath === 'string' ? rawOptions.landingPath.trim() : base.options.landingPath;
  next.options = {
    landingPath: MENU_ITEMS.some((i) => i.href === landing) ? landing : base.options.landingPath,
    showScanButton: bool(rawOptions.showScanButton, base.options.showScanButton),
    backupAutoUpload: bool(rawOptions.backupAutoUpload, base.options.backupAutoUpload),
    documentsMaxMb: intIn(rawOptions.documentsMaxMb, base.options.documentsMaxMb, CONFIG_LIMITS.documentsMaxMb.min, CONFIG_LIMITS.documentsMaxMb.max),
  };
  return next;
}

export interface ResolvedMenuItem {
  key: MenuKey;
  href: string;
  label: string;
  permission?: string;
  adminOnly?: boolean;
}

export interface ResolvedMenuGroup {
  key: GroupKey;
  label: string;
  items: ResolvedMenuItem[];
}

/** Apply labels, hidden flags and order to the menu definitions. Dashboard is always shown. */
export function buildMenu(config: AppConfig): ResolvedMenuGroup[] {
  const indexOf = (key: MenuKey) => MENU_ITEMS.findIndex((i) => i.key === key);
  const groups: ResolvedMenuGroup[] = [];
  for (const group of MENU_GROUPS) {
    const items = MENU_ITEMS
      .filter((i) => i.group === group.key)
      .map((i) => {
        const custom = config.menu[i.key] ?? {};
        return {
          key: i.key,
          href: i.href,
          label: custom.label?.trim() || i.label,
          permission: i.permission,
          adminOnly: i.adminOnly,
          hidden: Boolean(custom.hidden) && i.key !== 'dashboard',
          order: typeof custom.order === 'number' ? custom.order : indexOf(i.key),
        };
      })
      .filter((i) => !i.hidden)
      .sort((a, b) => (a.order - b.order) || (indexOf(a.key) - indexOf(b.key)))
      .map(({ key, href, label, permission, adminOnly }) => ({ key, href, label, permission, adminOnly }));
    if (!items.length) continue;
    groups.push({ key: group.key, label: config.groupLabels[group.key]?.trim() || group.label, items });
  }
  return groups;
}
