import { describe, expect, it } from 'vitest';
import {
  WORKSPACE_ACTIONS, WORKSPACE_RECENT_LIMIT, clampQuantity, cleanScanCode, defaultWorkspaceState, describeScanError,
  draftCounts, isWorkspaceAction, loadWorkspaceState, newScanKey, orderNextAction, orderProgress, sanitizeWorkspaceState,
  saveWorkspaceState, WORKSPACE_STORAGE_KEY, type WorkspacePersistedState,
} from '@/lib/workspace';

const order = {
  id: 'ord-1',
  orderNumber: 'ORD-1001',
  status: 'PICKING',
  customer: { name: 'Asha Rao' },
  items: [
    { id: 'i1', skuSnapshot: 'AIRA-BG-5', productNameSnapshot: 'AIRA', variantLabelSnapshot: 'Beige / UK 5', quantity: 2, pickedQty: 1, packedQty: 0 },
    { id: 'i2', skuSnapshot: 'AIRA-BG-6', productNameSnapshot: 'AIRA', variantLabelSnapshot: 'Beige / UK 6', quantity: 1, pickedQty: 0, packedQty: 0 },
  ],
};

describe('workspace actions', () => {
  it('defines the four main actions with their permissions', () => {
    expect(WORKSPACE_ACTIONS.map((a) => a.label)).toEqual(['Receive Stock', 'Pick Order', 'Pack Order', 'Stock Count']);
    expect(WORKSPACE_ACTIONS.map((a) => a.permission)).toEqual(['inventory.receive', 'orders.pick', 'orders.pack', 'inventory.count']);
  });

  it('checks action values', () => {
    expect(isWorkspaceAction('pick')).toBe(true);
    expect(isWorkspaceAction('ship')).toBe(false);
    expect(isWorkspaceAction(null)).toBe(false);
  });
});

describe('orderProgress', () => {
  it('adds picked quantities for picking', () => {
    expect(orderProgress(order, 'pick')).toEqual({ done: 1, total: 3, lines: 2, remaining: 2, percent: 33, complete: false });
  });

  it('adds packed quantities for packing', () => {
    expect(orderProgress(order, 'pack')).toEqual({ done: 0, total: 3, lines: 2, remaining: 3, percent: 0, complete: false });
  });

  it('treats a finished order as complete', () => {
    const picked = {
      ...order,
      status: 'PICKED',
      items: order.items.map((i) => ({ ...i, pickedQty: i.quantity })),
    };
    expect(orderProgress(picked, 'pick')).toMatchObject({ done: 3, total: 3, remaining: 0, percent: 100, complete: true });
  });

  it('handles an order with no items', () => {
    const empty = { ...order, status: 'CONFIRMED', items: [] };
    expect(orderProgress(empty, 'pick')).toMatchObject({ done: 0, total: 0, remaining: 0, percent: 0, complete: false });
  });
});

describe('orderNextAction', () => {
  it('shows the units left to pick', () => {
    expect(orderNextAction(order, 'pick')).toEqual({ label: 'Pick 2 more units', href: null });
  });

  it('uses a singular label for one unit', () => {
    const oneLeft = { ...order, items: [{ ...order.items[0]!, quantity: 2, pickedQty: 1 }] };
    expect(orderNextAction(oneLeft, 'pick')).toEqual({ label: 'Pick 1 more unit', href: null });
  });

  it('points a picked order to packing', () => {
    const next = orderNextAction({ ...order, status: 'PICKED' }, 'pick');
    expect(next.label).toBe('Picked — move to packing');
    expect(next.href).toBe('/picking?order=ord-1&tab=packing');
  });

  it('shows packing progress and the dispatch link', () => {
    expect(orderNextAction(order, 'pack')).toEqual({ label: 'Pack 3 more units', href: null });
    const packed = { ...order, status: 'PACKED' };
    expect(orderNextAction(packed, 'pack')).toEqual({ label: 'Packed — ready for dispatch', href: '/orders?id=ord-1' });
  });
});

describe('scan helpers', () => {
  it('clamps quantities to a whole number of at least 1', () => {
    expect(clampQuantity(3)).toBe(3);
    expect(clampQuantity('4')).toBe(4);
    expect(clampQuantity(0)).toBe(1);
    expect(clampQuantity(-5)).toBe(1);
    expect(clampQuantity('abc')).toBe(1);
    expect(clampQuantity(2.9)).toBe(2);
    expect(clampQuantity(999999)).toBe(10000);
  });

  it('cleans scanned codes', () => {
    expect(cleanScanCode('  AIRA-BG-5 ')).toBe('AIRA-BG-5');
    expect(cleanScanCode(null)).toBe('');
  });

  it('builds unique idempotency keys', () => {
    const a = newScanKey('pick', 1700000000000);
    const b = newScanKey('pick', 1700000000000);
    expect(a).toMatch(/^ws-pick-1700000000000-/);
    expect(a).not.toBe(b);
  });

  it('keeps only draft stock counts', () => {
    const items = [{ id: '1', status: 'DRAFT' }, { id: '2', status: 'COMPLETED' }, { id: '3' }, { id: '4', status: 'DRAFT' }];
    expect(draftCounts(items).map((i) => i.id)).toEqual(['1', '4']);
  });

  it('describes clear scan errors', () => {
    expect(describeScanError('WRONG_SKU', 'Wrong product scanned: X.', 'pack')).toEqual({ title: 'WRONG PRODUCT SCANNED', message: 'Wrong product scanned: X.' });
    expect(describeScanError('NOT_FOUND', 'No product found.', 'receive').title).toBe('Product not found');
    expect(describeScanError('INSUFFICIENT_STOCK', 'Not enough stock.', 'receive').title).toBe('Not enough stock');
    expect(describeScanError(undefined, 'Failed to fetch', 'receive').title).toBe('Network error');
    expect(describeScanError(undefined, 'Something odd happened.', 'pick').title).toBe('Scan not accepted');
  });
});

describe('saved workspace state', () => {
  it('returns defaults when storage is empty or broken', () => {
    expect(loadWorkspaceState({ getItem: () => null })).toEqual(defaultWorkspaceState());
    expect(loadWorkspaceState({ getItem: () => '{not json' })).toEqual(defaultWorkspaceState());
    expect(loadWorkspaceState(null)).toEqual(defaultWorkspaceState());
  });

  it('round-trips a saved state', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
    };
    const state: WorkspacePersistedState = {
      ...defaultWorkspaceState(),
      action: 'pick',
      qty: { receive: 2, pick: 3, pack: 1, count: 5 },
      receiveRef: 'INV-22',
      selectedOrder: { pick: 'ord-1', pack: '' },
      feedback: { tone: 'success', title: 'Item picked', message: 'Picked 1 of 2.', at: 1700000000000 },
      recent: [{ id: 'r1', action: 'pick', code: 'AIRA-BG-5', title: 'Item picked', tone: 'success', at: 1700000000000 }],
      pending: {
        action: 'pick', code: 'AIRA-BG-6', quantity: 2, targetId: 'ord-1', targetLabel: 'ORD-1001 · Asha Rao',
        preview: { productName: 'AIRA', sku: 'AIRA-BG-6', variant: 'Beige / UK 6', available: 4, location: 'MAIN / A1', imageUrl: null },
      },
      sessionCount: 7,
    };
    saveWorkspaceState(state, storage);
    expect(store.has(WORKSPACE_STORAGE_KEY)).toBe(true);
    expect(loadWorkspaceState(storage)).toEqual(state);
  });

  it('sanitizes bad values from saved state', () => {
    const restored = sanitizeWorkspaceState({
      action: 'fly',
      qty: { receive: 0, pick: 'x', pack: 2.8, count: 99999 },
      feedback: { tone: 'success', title: '', message: '' },
      recent: [
        { id: 'a', action: 'pick', code: 'SKU-1', title: 'ok', tone: 'success', at: 1 },
        { id: 'b', action: 'bogus', code: 'SKU-2', title: 'bad', tone: 'success', at: 2 },
        { id: 'c', action: 'pick', code: '', title: 'no code', tone: 'error', at: 3 },
        { id: 'd', action: 'pack', code: 'SKU-3', title: 'bad tone', tone: 'meh', at: 4 },
      ],
    });
    expect(restored.action).toBe('receive');
    expect(restored.qty).toEqual({ receive: 1, pick: 1, pack: 2, count: 10000 });
    expect(restored.feedback).toBeNull();
    expect(restored.recent.map((r) => r.id)).toEqual(['a']);
  });

  it('caps the recent scan list', () => {
    const recent = Array.from({ length: WORKSPACE_RECENT_LIMIT + 5 }).map((_, i) => ({
      id: `r${i}`, action: 'receive', code: `SKU-${i}`, title: 'Stock received', tone: 'success', at: i,
    }));
    expect(sanitizeWorkspaceState({ recent }).recent).toHaveLength(WORKSPACE_RECENT_LIMIT);
  });

  it('drops a pending scan when its order or count is no longer selected', () => {
    const base = {
      action: 'pick',
      selectedOrder: { pick: 'ord-1', pack: '' },
      pending: { action: 'pick', code: 'SKU-1', quantity: 1, targetId: 'ord-2', targetLabel: null, preview: null },
    };
    expect(sanitizeWorkspaceState(base).pending).toBeNull();
    const countBase = {
      action: 'count',
      selectedCountId: '',
      pending: { action: 'count', code: 'SKU-1', quantity: 1, targetId: 'count-1', targetLabel: null, preview: null },
    };
    expect(sanitizeWorkspaceState(countBase).pending).toBeNull();
    const receiveBase = {
      action: 'receive',
      pending: { action: 'receive', code: 'SKU-1', quantity: 3, targetId: null, targetLabel: null, preview: null },
    };
    expect(sanitizeWorkspaceState(receiveBase).pending).toMatchObject({ code: 'SKU-1', quantity: 3 });
  });
});
