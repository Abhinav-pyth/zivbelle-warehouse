/**
 * Helpers for the mobile Warehouse Workspace.
 * This file has no server-only imports so the browser and tests can use it.
 */

export type WorkspaceAction = 'receive' | 'pick' | 'pack' | 'count';

export interface WorkspaceActionDef {
  value: WorkspaceAction;
  label: string;
  title: string;
  description: string;
  permission: string;
}

export const WORKSPACE_ACTIONS: WorkspaceActionDef[] = [
  { value: 'receive', label: 'Receive Stock', title: 'Receive Stock', description: 'Receive units into stock', permission: 'inventory.receive' },
  { value: 'pick', label: 'Pick Order', title: 'Pick Order', description: 'Scan items for an order', permission: 'orders.pick' },
  { value: 'pack', label: 'Pack Order', title: 'Pack Order', description: 'Verify items before packing', permission: 'orders.pack' },
  { value: 'count', label: 'Stock Count', title: 'Stock Count', description: 'Scan units in a count session', permission: 'inventory.count' },
];

export const WORKSPACE_STORAGE_KEY = 'ziv-workspace-state-v1';
export const WORKSPACE_MAX_QUANTITY = 10_000;
export const WORKSPACE_RECENT_LIMIT = 8;

export interface WorkspaceOrderItemLike {
  id: string;
  skuSnapshot: string;
  productNameSnapshot: string;
  variantLabelSnapshot: string;
  quantity: number;
  pickedQty: number;
  packedQty: number;
}

export interface WorkspaceOrderLike {
  id: string;
  orderNumber: string;
  status: string;
  customer?: { name?: string | null } | null;
  channel?: { name?: string | null } | null;
  items: WorkspaceOrderItemLike[];
}

export interface OrderProgress {
  done: number;
  total: number;
  lines: number;
  remaining: number;
  percent: number;
  complete: boolean;
}

/** Pick/pack counts for one order. */
export function orderProgress(order: Pick<WorkspaceOrderLike, 'items' | 'status'>, action: 'pick' | 'pack'): OrderProgress {
  const items = order.items ?? [];
  const doneKey = action === 'pick' ? 'pickedQty' : 'packedQty';
  const done = items.reduce((sum, item) => sum + (item[doneKey] ?? 0), 0);
  const total = items.reduce((sum, item) => sum + (item.quantity ?? 0), 0);
  const completeStatus = action === 'pick' ? 'PICKED' : 'PACKED';
  const complete = total > 0 ? done >= total : order.status === completeStatus;
  const remaining = Math.max(0, total - done);
  return {
    done,
    total,
    lines: items.length,
    remaining,
    percent: total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0,
    complete,
  };
}

export interface OrderNextAction {
  label: string;
  href: string | null;
}

/** Short next step for an order card. */
export function orderNextAction(order: Pick<WorkspaceOrderLike, 'id' | 'status' | 'items'>, action: 'pick' | 'pack'): OrderNextAction {
  const progress = orderProgress(order, action);
  if (action === 'pick') {
    if (progress.complete || order.status === 'PICKED') {
      return { label: 'Picked — move to packing', href: `/picking?order=${encodeURIComponent(order.id)}&tab=packing` };
    }
    return { label: `Pick ${progress.remaining} more unit${progress.remaining === 1 ? '' : 's'}`, href: null };
  }
  if (progress.complete || order.status === 'PACKED') {
    return { label: 'Packed — ready for dispatch', href: `/orders?id=${encodeURIComponent(order.id)}` };
  }
  return { label: `Pack ${progress.remaining} more unit${progress.remaining === 1 ? '' : 's'}`, href: null };
}

export interface WorkspaceFeedback {
  tone: 'success' | 'error' | 'info';
  title: string;
  message: string;
  code?: string;
  at: number;
  /** Set when a picked order can now be packed. */
  advanceToPackId?: string;
}

export interface WorkspaceScanLog {
  id: string;
  action: WorkspaceAction;
  code: string;
  title: string;
  tone: 'success' | 'error';
  at: number;
}

export interface WorkspacePendingPreview {
  productName: string;
  sku: string;
  variant: string;
  available: number | null;
  location: string | null;
  imageUrl: string | null;
}

export interface WorkspacePending {
  action: WorkspaceAction;
  code: string;
  quantity: number;
  preview: WorkspacePendingPreview | null;
  targetId: string | null;
  targetLabel: string | null;
}

export interface WorkspacePersistedState {
  action: WorkspaceAction;
  qty: Record<WorkspaceAction, number>;
  receiveRef: string;
  selectedOrder: { pick: string; pack: string };
  selectedCountId: string;
  feedback: WorkspaceFeedback | null;
  recent: WorkspaceScanLog[];
  pending: WorkspacePending | null;
  sessionCount: number;
}

export function clampQuantity(value: unknown, max = WORKSPACE_MAX_QUANTITY): number {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(max, n);
}

export function cleanScanCode(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

export function newScanKey(prefix: string, now = Date.now()): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `ws-${prefix}-${now}-${random}`;
}

export function draftCounts<T extends { status?: string | null }>(items: T[]): T[] {
  return (items ?? []).filter((item) => (item.status ?? '') === 'DRAFT');
}

export function isWorkspaceAction(value: unknown): value is WorkspaceAction {
  return WORKSPACE_ACTIONS.some((a) => a.value === value);
}

export function defaultWorkspaceState(): WorkspacePersistedState {
  return {
    action: 'receive',
    qty: { receive: 1, pick: 1, pack: 1, count: 1 },
    receiveRef: '',
    selectedOrder: { pick: '', pack: '' },
    selectedCountId: '',
    feedback: null,
    recent: [],
    pending: null,
    sessionCount: 0,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function sanitizeFeedback(raw: unknown): WorkspaceFeedback | null {
  if (!raw || typeof raw !== 'object') return null;
  const f = raw as Record<string, unknown>;
  const tone = f.tone === 'success' || f.tone === 'error' || f.tone === 'info' ? f.tone : null;
  const title = typeof f.title === 'string' ? f.title.slice(0, 160) : '';
  const message = typeof f.message === 'string' ? f.message.slice(0, 600) : '';
  const at = typeof f.at === 'number' && Number.isFinite(f.at) ? f.at : 0;
  if (!tone || !title || !message) return null;
  const out: WorkspaceFeedback = { tone, title, message, at };
  if (typeof f.code === 'string' && f.code) out.code = f.code.slice(0, 60);
  if (typeof f.advanceToPackId === 'string' && f.advanceToPackId) out.advanceToPackId = f.advanceToPackId;
  return out;
}

function sanitizePending(raw: unknown, validIds: { countId: string; orders: Record<'pick' | 'pack', string> }): WorkspacePending | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (!isWorkspaceAction(p.action)) return null;
  const code = cleanScanCode(p.code).slice(0, 100);
  if (!code) return null;
  let preview: WorkspacePendingPreview | null = null;
  if (p.preview && typeof p.preview === 'object') {
    const pv = p.preview as Record<string, unknown>;
    if (typeof pv.productName === 'string' && typeof pv.sku === 'string') {
      preview = {
        productName: pv.productName.slice(0, 200),
        sku: pv.sku.slice(0, 100),
        variant: typeof pv.variant === 'string' ? pv.variant.slice(0, 120) : '',
        available: typeof pv.available === 'number' && Number.isFinite(pv.available) ? pv.available : null,
        location: typeof pv.location === 'string' ? pv.location.slice(0, 200) : null,
        imageUrl: typeof pv.imageUrl === 'string' ? pv.imageUrl.slice(0, 1000) : null,
      };
    }
  }
  const rawTarget = typeof p.targetId === 'string' ? p.targetId : null;
  // Drop a pending scan when its order or count is no longer selected.
  let targetId: string | null = null;
  if (p.action === 'count') {
    if (!rawTarget || rawTarget !== validIds.countId) return null;
    targetId = rawTarget;
  } else if (p.action === 'pick' || p.action === 'pack') {
    if (!rawTarget || rawTarget !== validIds.orders[p.action]) return null;
    targetId = rawTarget;
  }
  return {
    action: p.action,
    code,
    quantity: clampQuantity(p.quantity),
    preview,
    targetId,
    targetLabel: typeof p.targetLabel === 'string' ? p.targetLabel.slice(0, 160) : null,
  };
}

/** Merge saved browser state with safe defaults. Bad or stale values are dropped. */
export function sanitizeWorkspaceState(raw: unknown): WorkspacePersistedState {
  const base = defaultWorkspaceState();
  const data = asRecord(raw);

  const action = isWorkspaceAction(data.action) ? data.action : base.action;

  const rawQty = asRecord(data.qty);
  const qty: Record<WorkspaceAction, number> = {
    receive: clampQuantity(rawQty.receive),
    pick: clampQuantity(rawQty.pick),
    pack: clampQuantity(rawQty.pack),
    count: clampQuantity(rawQty.count),
  };

  const rawOrders = asRecord(data.selectedOrder);
  const selectedOrder = {
    pick: typeof rawOrders.pick === 'string' ? rawOrders.pick.slice(0, 100) : '',
    pack: typeof rawOrders.pack === 'string' ? rawOrders.pack.slice(0, 100) : '',
  };
  const selectedCountId = typeof data.selectedCountId === 'string' ? data.selectedCountId.slice(0, 100) : '';
  const receiveRef = typeof data.receiveRef === 'string' ? data.receiveRef.slice(0, 120) : '';

  const recent: WorkspaceScanLog[] = Array.isArray(data.recent)
    ? data.recent
        .map((entry): WorkspaceScanLog | null => {
          const e = asRecord(entry);
          if (!isWorkspaceAction(e.action)) return null;
          const code = cleanScanCode(e.code).slice(0, 100);
          const title = typeof e.title === 'string' ? e.title.slice(0, 160) : '';
          if (!code || !title || (e.tone !== 'success' && e.tone !== 'error')) return null;
          return {
            id: typeof e.id === 'string' && e.id ? e.id.slice(0, 120) : `${e.action}-${e.at ?? 0}-${code}`,
            action: e.action,
            code,
            title,
            tone: e.tone,
            at: typeof e.at === 'number' && Number.isFinite(e.at) ? e.at : 0,
          };
        })
        .filter((entry): entry is WorkspaceScanLog => Boolean(entry))
        .slice(0, WORKSPACE_RECENT_LIMIT)
    : [];

  const feedback = sanitizeFeedback(data.feedback);
  const pending = sanitizePending(data.pending, { countId: selectedCountId, orders: selectedOrder });
  const sessionCount = typeof data.sessionCount === 'number' && Number.isFinite(data.sessionCount) && data.sessionCount >= 0
    ? Math.trunc(data.sessionCount)
    : 0;

  return { action, qty, receiveRef, selectedOrder, selectedCountId, feedback, recent, pending, sessionCount };
}

export function loadWorkspaceState(storage?: Pick<Storage, 'getItem'> | null): WorkspacePersistedState {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return defaultWorkspaceState();
    const raw = store.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return defaultWorkspaceState();
    return sanitizeWorkspaceState(JSON.parse(raw));
  } catch {
    return defaultWorkspaceState();
  }
}

export function saveWorkspaceState(state: WorkspacePersistedState, storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return;
    store.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage may be full or blocked. The workspace still works for this session.
  }
}

export interface ScanErrorInfo {
  title: string;
  message: string;
}

/** Clear title and message for a rejected scan or a failed save. */
export function describeScanError(apiCode: string | undefined, fallbackMessage: string, action: WorkspaceAction): ScanErrorInfo {
  const message = (fallbackMessage || '').trim() || 'The scan could not be saved. Try again.';
  const network = /fetch|network|connect/i.test(message);
  if (network) {
    return { title: 'Network error', message: 'The scan was not saved. Check the connection and try again.' };
  }
  switch (apiCode) {
    case 'WRONG_SKU':
      return { title: 'WRONG PRODUCT SCANNED', message };
    case 'NOT_FOUND':
    case 'VARIANT_NOT_FOUND':
      return { title: 'Product not found', message };
    case 'INSUFFICIENT_STOCK':
      return { title: 'Not enough stock', message };
    case 'ALREADY_PICKED':
    case 'ALREADY_PACKED':
      return { title: 'Item already complete', message };
    case 'OVER_PICK':
    case 'OVER_PACK':
      return { title: 'Quantity is too high', message };
    case 'VARIANT_INACTIVE':
      return { title: 'Product is inactive', message };
    case 'INVALID_QUANTITY':
      return { title: 'Check the quantity', message };
    case 'DUPLICATE_REQUEST':
      return { title: 'Scan already saved', message };
    default:
      return {
        title: action === 'receive' ? 'Stock was not received' : action === 'count' ? 'Count was not saved' : 'Scan not accepted',
        message,
      };
  }
}
