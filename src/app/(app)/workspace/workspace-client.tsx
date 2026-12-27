'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  AlertTriangle, ArrowRight, Camera, CheckCircle2, ChevronRight, ClipboardCheck, History, ListChecks, MapPin, Minus,
  Package, PackageCheck, PackagePlus, Plus, RefreshCw, ScanLine, Search,
} from 'lucide-react';
import { Badge, statusVariant } from '@/components/ui/badge';
import { EmptyState, PageHeader, Spinner } from '@/components/ui/feedback';
import { apiFetch, ClientApiError } from '@/lib/client';
import { scanTone } from '@/lib/scan-feedback';
import { cn } from '@/lib/utils';
import {
  WORKSPACE_ACTIONS, WORKSPACE_RECENT_LIMIT, clampQuantity, cleanScanCode, defaultWorkspaceState, describeScanError,
  draftCounts, loadWorkspaceState, newScanKey, orderNextAction, orderProgress, saveWorkspaceState,
  type WorkspaceAction, type WorkspaceFeedback, type WorkspaceOrderLike, type WorkspacePendingPreview, type WorkspacePersistedState,
} from '@/lib/workspace';

const CameraScannerDialog = dynamic(() => import('@/components/scanner/camera-scanner-dialog').then((m) => m.CameraScannerDialog), {
  ssr: false,
  loading: () => null,
});

const ACTION_ICONS: Record<WorkspaceAction, React.ComponentType<{ className?: string }>> = {
  receive: PackagePlus,
  pick: ClipboardCheck,
  pack: PackageCheck,
  count: ListChecks,
};

interface InventoryCardItem {
  id: string;
  sku: string;
  barcodeValue: string;
  productId: string;
  productName: string;
  designCode: string;
  imageUrl: string | null;
  colour: string;
  size: string;
  available: number;
  onHand: number;
  reserved: number;
  location: string | null;
  reorderLevel: number;
  isActive: boolean;
}

interface LookupVariant {
  id: string;
  sku: string;
  productName: string;
  colour: string;
  size: string;
  available: number;
  location: string | null;
  imageUrl: string | null;
}

interface CountSession {
  id: string;
  countNumber: string;
  status?: string;
  warehouse?: { name?: string } | null;
  _count?: { items?: number } | null;
}

interface WorkspaceOrder extends WorkspaceOrderLike {
  orderDate?: string;
  notes?: string | null;
  items: (WorkspaceOrderLike['items'][number] & {
    variant?: { id?: string; location?: { code: string; rack?: string | null; shelf?: string | null; bin?: string | null; warehouse?: { code?: string | null } | null } | null } | null;
  })[];
}

function timeLabel(at: number): string {
  if (!at) return '';
  try {
    return new Date(at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function newLogId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function shortLocation(loc?: { code?: string; rack?: string | null; shelf?: string | null; bin?: string | null; warehouse?: { code?: string | null } | null } | null): string | null {
  if (!loc) return null;
  const parts: string[] = [];
  const head = loc.warehouse?.code ? `${loc.warehouse.code} / ${loc.code ?? ''}`.trim() : (loc.code ?? '');
  if (head) parts.push(head);
  if (loc.rack) parts.push(`Rack ${loc.rack}`);
  if (loc.shelf) parts.push(`Shelf ${loc.shelf}`);
  if (loc.bin) parts.push(`Bin ${loc.bin}`);
  return parts.length ? parts.join(' · ') : null;
}

export function WorkspaceClient({ permissions }: { permissions: string[] }) {
  const allowedActions = React.useMemo(
    () => WORKSPACE_ACTIONS.filter((a) => permissions.includes(a.permission)).map((a) => a.value),
    [permissions],
  );
  const canReadInventory = permissions.includes('inventory.read');
  const canReadOrders = permissions.includes('orders.read');

  const [hydrated, setHydrated] = React.useState(false);
  const [state, setState] = React.useState<WorkspacePersistedState>(defaultWorkspaceState);

  const [scanInput, setScanInput] = React.useState('');
  const [checking, setChecking] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [cameraOpen, setCameraOpen] = React.useState(false);

  const [pickQueue, setPickQueue] = React.useState<WorkspaceOrder[]>([]);
  const [packQueue, setPackQueue] = React.useState<WorkspaceOrder[]>([]);
  const [queuesLoading, setQueuesLoading] = React.useState(false);
  const [queuesError, setQueuesError] = React.useState<string | null>(null);

  const [counts, setCounts] = React.useState<CountSession[]>([]);
  const [countsLoading, setCountsLoading] = React.useState(false);
  const [countsError, setCountsError] = React.useState<string | null>(null);

  const [inventory, setInventory] = React.useState<InventoryCardItem[]>([]);
  const [inventoryTotal, setInventoryTotal] = React.useState(0);
  const [inventorySearch, setInventorySearch] = React.useState('');
  const [inventoryLoading, setInventoryLoading] = React.useState(false);
  const [inventoryError, setInventoryError] = React.useState<string | null>(null);
  const [inventoryReloadKey, setInventoryReloadKey] = React.useState(0);

  const inputRef = React.useRef<HTMLInputElement>(null);
  const actionPanelRef = React.useRef<HTMLDivElement>(null);

  const action = state.action;
  const actionDef = WORKSPACE_ACTIONS.find((a) => a.value === action) ?? WORKSPACE_ACTIONS[0];
  const ActionIcon = ACTION_ICONS[action];

  // Restore the saved workspace once on the client.
  React.useEffect(() => {
    setState(loadWorkspaceState());
    setHydrated(true);
  }, []);

  // Persist scan state so a reload or phone lock does not lose work.
  React.useEffect(() => {
    if (!hydrated) return;
    saveWorkspaceState(state);
  }, [state, hydrated]);

  // If the saved action is not allowed for this user, move to the first allowed action.
  React.useEffect(() => {
    if (!hydrated) return;
    if (allowedActions.length === 0) return;
    if (allowedActions.includes(state.action)) return;
    setState((prev) => ({ ...prev, action: allowedActions[0]!, pending: null, feedback: null }));
  }, [hydrated, state.action, allowedActions]);

  const loadQueues = React.useCallback(async () => {
    if (!canReadOrders) return;
    setQueuesLoading(true);
    setQueuesError(null);
    try {
      const [pickRes, packRes] = await Promise.all([
        apiFetch<{ items: WorkspaceOrder[] }>('/api/orders?status=CONFIRMED,PICKING&pageSize=100'),
        apiFetch<{ items: WorkspaceOrder[] }>('/api/orders?status=PICKED,PACKING&pageSize=100'),
      ]);
      setPickQueue(pickRes.items ?? []);
      setPackQueue(packRes.items ?? []);
    } catch (err) {
      setQueuesError(err instanceof Error ? err.message : 'Could not load the order queues.');
    } finally {
      setQueuesLoading(false);
    }
  }, [canReadOrders]);

  const loadCounts = React.useCallback(async () => {
    if (!canReadInventory) return;
    setCountsLoading(true);
    setCountsError(null);
    try {
      const res = await apiFetch<{ items: CountSession[] }>('/api/inventory/stock-count');
      setCounts(draftCounts(res.items ?? []));
    } catch (err) {
      setCountsError(err instanceof Error ? err.message : 'Could not load stock counts.');
    } finally {
      setCountsLoading(false);
    }
  }, [canReadInventory]);

  React.useEffect(() => {
    void loadQueues();
  }, [loadQueues]);

  React.useEffect(() => {
    void loadCounts();
  }, [loadCounts]);

  // Inventory list with a short debounce for search text.
  React.useEffect(() => {
    if (!canReadInventory) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setInventoryLoading(true);
      setInventoryError(null);
      const params = new URLSearchParams({ pageSize: '30' });
      const term = inventorySearch.trim();
      if (term) params.set('search', term);
      apiFetch<{ items: InventoryCardItem[]; total: number }>(`/api/inventory?${params.toString()}`, { signal: controller.signal })
        .then((res) => {
          setInventory(res.items ?? []);
          setInventoryTotal(res.total ?? 0);
        })
        .catch((err) => {
          if ((err as { name?: string })?.name === 'AbortError') return;
          setInventoryError(err instanceof Error ? err.message : 'Could not load inventory.');
        })
        .finally(() => {
          if (!controller.signal.aborted) setInventoryLoading(false);
        });
    }, inventorySearch.trim() ? 300 : 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [inventorySearch, inventoryReloadKey, canReadInventory]);

  const selectedPickOrder = pickQueue.find((o) => o.id === state.selectedOrder.pick) ?? null;
  const selectedPackOrder = packQueue.find((o) => o.id === state.selectedOrder.pack) ?? null;
  const selectedOrder = action === 'pick' ? selectedPickOrder : action === 'pack' ? selectedPackOrder : null;
  const selectedCount = counts.find((c) => c.id === state.selectedCountId) ?? null;
  const activeQueue = action === 'pick' ? pickQueue : action === 'pack' ? packQueue : [];

  const refocusInput = React.useCallback(() => {
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 60);
  }, []);

  const scrollToScanner = React.useCallback(() => {
    if (typeof window === 'undefined' || window.innerWidth >= 1024) return;
    window.setTimeout(() => actionPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  }, []);

  function chooseAction(next: WorkspaceAction) {
    if (!allowedActions.includes(next)) return;
    setScanInput('');
    setState((prev) => (prev.action === next
      ? { ...prev, pending: null }
      : { ...prev, action: next, pending: null, feedback: null }));
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      window.setTimeout(() => actionPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 40);
    }
  }

  function selectOrder(nextAction: 'pick' | 'pack', id: string) {
    setState((prev) => ({
      ...prev,
      selectedOrder: { ...prev.selectedOrder, [nextAction]: id },
      pending: prev.pending && prev.pending.action === nextAction && prev.pending.targetId === id ? prev.pending : null,
      feedback: null,
    }));
    setScanInput('');
    scrollToScanner();
  }

  function selectCount(id: string) {
    setState((prev) => ({
      ...prev,
      selectedCountId: id,
      pending: prev.pending && prev.pending.action === 'count' && prev.pending.targetId === id ? prev.pending : null,
      feedback: null,
    }));
    setScanInput('');
    scrollToScanner();
  }

  function recordFailure(fbAction: WorkspaceAction, code: string, title: string, message: string, apiCode?: string) {
    scanTone('error');
    const at = Date.now();
    const feedback: WorkspaceFeedback = { tone: 'error', title, message, at, ...(apiCode ? { code: apiCode } : {}) };
    setState((prev) => ({
      ...prev,
      pending: null,
      feedback,
      recent: [
        { id: newLogId(), action: fbAction, code: code || '—', title, tone: 'error' as const, at },
        ...prev.recent,
      ].slice(0, WORKSPACE_RECENT_LIMIT),
    }));
  }

  async function checkScan(raw: string) {
    const code = cleanScanCode(raw);
    const currentAction = state.action;
    if (checking || submitting) return;
    if (!allowedActions.includes(currentAction)) return;
    if (!code) {
      setState((prev) => ({ ...prev, feedback: { tone: 'error', title: 'Scan something first', message: 'Scan a barcode or type a SKU, then press Check scan.', at: Date.now() } }));
      inputRef.current?.focus();
      return;
    }
    if (currentAction === 'pick' && !selectedPickOrder) {
      recordFailure(currentAction, code, 'Select an order first', 'Choose an order to pick, then scan its items.');
      return;
    }
    if (currentAction === 'pack' && !selectedPackOrder) {
      recordFailure(currentAction, code, 'Select an order first', 'Choose an order to pack, then scan its items.');
      return;
    }
    if (currentAction === 'count' && !selectedCount) {
      recordFailure(currentAction, code, 'Select a count session first', 'Choose a draft stock count, then scan units.');
      return;
    }

    setChecking(true);
    let preview: WorkspacePendingPreview | null = null;
    try {
      const res = await apiFetch<{ variant: LookupVariant }>('/api/scanner/lookup', { method: 'POST', json: { code } });
      const v = res.variant;
      preview = {
        productName: v.productName,
        sku: v.sku,
        variant: `${v.colour} / ${v.size}`,
        available: v.available,
        location: v.location ?? null,
        imageUrl: v.imageUrl ?? null,
      };
    } catch (err) {
      const apiCode = err instanceof ClientApiError ? err.code : '';
      if (currentAction === 'receive') {
        const info = describeScanError(apiCode || 'NOT_FOUND', err instanceof Error ? err.message : 'Product not found.', currentAction);
        recordFailure(currentAction, code, info.title, info.message, apiCode || 'NOT_FOUND');
        setChecking(false);
        setScanInput('');
        refocusInput();
        return;
      }
      // Pick, pack and count check the SKU against the selected order or count when saving.
    }

    const order = currentAction === 'pick' ? selectedPickOrder : currentAction === 'pack' ? selectedPackOrder : null;
    const targetId = currentAction === 'count' ? selectedCount?.id ?? null : order?.id ?? null;
    const targetLabel = currentAction === 'pick' || currentAction === 'pack'
      ? (order ? `${order.orderNumber} · ${order.customer?.name ?? ''}`.trim() : null)
      : currentAction === 'count'
        ? (selectedCount ? `${selectedCount.countNumber} · ${selectedCount.warehouse?.name ?? ''}`.trim() : null)
        : state.receiveRef.trim() ? `Ref: ${state.receiveRef.trim()}` : null;

    setState((prev) => ({
      ...prev,
      pending: {
        action: currentAction,
        code,
        quantity: clampQuantity(prev.qty[currentAction]),
        preview,
        targetId,
        targetLabel,
      },
      feedback: null,
    }));
    setScanInput('');
    setChecking(false);
  }

  function setPendingQuantity(next: number) {
    const quantity = clampQuantity(next);
    setState((prev) => (prev.pending
      ? { ...prev, pending: { ...prev.pending, quantity }, qty: { ...prev.qty, [prev.pending.action]: quantity } }
      : prev));
  }

  function cancelPending() {
    setState((prev) => ({ ...prev, pending: null }));
    refocusInput();
  }

  async function confirmPending() {
    const pending = state.pending;
    if (!pending || submitting || checking) return;
    setSubmitting(true);
    const idempotencyKey = newScanKey(pending.action);
    const at = Date.now();
    try {
      let title = 'Saved';
      let message = '';
      let advanceToPackId: string | undefined;

      if (pending.action === 'receive') {
        const res = await apiFetch<{ message: string; variant?: InventoryCardItem }>('/api/inventory/stock-in', {
          method: 'POST',
          json: {
            sku: pending.code,
            quantity: pending.quantity,
            supplierId: null,
            purchaseReference: state.receiveRef.trim() || null,
            date: todayIso(),
            idempotencyKey,
          },
        });
        title = 'Stock received';
        message = res.message;
        if (res.variant) {
          const updated = res.variant;
          setInventory((prev) => prev.map((item) => (item.id === updated.id ? { ...item, available: updated.available, onHand: updated.onHand } : item)));
        }
      } else if (pending.action === 'pick' || pending.action === 'pack') {
        const queue = pending.action === 'pick' ? pickQueue : packQueue;
        const order = queue.find((o) => o.id === pending.targetId);
        if (!order) throw new Error('The selected order is no longer in the queue. Select it again.');
        const res = await apiFetch<{ order: WorkspaceOrder; message: string }>(`/api/orders/${encodeURIComponent(order.id)}/${pending.action}`, {
          method: 'POST',
          json: { sku: pending.code, quantity: pending.quantity, idempotencyKey },
        });
        if (pending.action === 'pick') {
          setPickQueue((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
          title = res.order.status === 'PICKED' ? 'Order fully picked' : 'Item picked';
          if (res.order.status === 'PICKED') {
            advanceToPackId = res.order.id;
            void loadQueues();
          }
        } else {
          setPackQueue((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
          title = res.order.status === 'PACKED' ? 'Packing complete' : 'Item packed';
        }
        message = res.message;
      } else {
        if (!pending.targetId) throw new Error('Select a stock count session first.');
        const res = await apiFetch<{ message: string }>(`/api/inventory/stock-count/${encodeURIComponent(pending.targetId)}/scan`, {
          method: 'POST',
          json: { sku: pending.code, quantity: pending.quantity, idempotencyKey },
        });
        title = 'Count recorded';
        message = res.message;
      }

      scanTone('success');
      const feedback: WorkspaceFeedback = { tone: 'success', title, message, at, ...(advanceToPackId ? { advanceToPackId } : {}) };
      setState((prev) => ({
        ...prev,
        pending: null,
        feedback,
        sessionCount: prev.sessionCount + 1,
        recent: [
          { id: newLogId(), action: pending.action, code: pending.code, title, tone: 'success' as const, at },
          ...prev.recent,
        ].slice(0, WORKSPACE_RECENT_LIMIT),
      }));
      if (pending.action === 'count') void loadCounts();
      refocusInput();
    } catch (err) {
      const apiCode = err instanceof ClientApiError ? err.code : '';
      const info = describeScanError(apiCode || undefined, err instanceof Error ? err.message : 'The scan could not be saved.', pending.action);
      recordFailure(pending.action, pending.code, info.title, info.message, apiCode || undefined);
      if (pending.action === 'pick' || pending.action === 'pack') void loadQueues();
      refocusInput();
    } finally {
      setSubmitting(false);
    }
  }

  function startPacking(orderId: string) {
    setState((prev) => ({
      ...prev,
      action: 'pack',
      selectedOrder: { ...prev.selectedOrder, pack: orderId },
      pending: null,
      feedback: null,
    }));
    setScanInput('');
    scrollToScanner();
  }

  const busy = checking || submitting;

  return (
    <div className="pb-6">
      <PageHeader
        title="Warehouse Workspace"
        description="A simple mobile workspace for the warehouse floor. Receive stock, pick and pack orders, or run a stock count by scanning barcodes."
      />

      {/* Four main actions */}
      <section aria-label="Warehouse actions">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
          {WORKSPACE_ACTIONS.map((def) => {
            const allowed = allowedActions.includes(def.value);
            const active = action === def.value;
            const Icon = ACTION_ICONS[def.value];
            const badge =
              def.value === 'pick' ? pickQueue.filter((o) => orderProgress(o, 'pick').complete === false).length
              : def.value === 'pack' ? packQueue.filter((o) => orderProgress(o, 'pack').complete === false).length
              : def.value === 'count' ? counts.length
              : 0;
            return (
              <button
                key={def.value}
                type="button"
                onClick={() => chooseAction(def.value)}
                disabled={!allowed}
                aria-pressed={active}
                title={allowed ? def.title : 'Your role does not allow this action'}
                className={cn(
                  'flex min-h-[96px] flex-col items-start justify-between gap-2 rounded-2xl border-2 p-3 text-left transition-colors sm:min-h-[112px] sm:p-4',
                  active ? 'border-ink bg-ink text-white shadow-md' : 'border-neutral-200 bg-white text-ink hover:border-neutral-400',
                  !allowed && 'cursor-not-allowed opacity-40',
                )}
              >
                <span className="flex w-full items-start justify-between gap-2">
                  <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl', active ? 'bg-white/15 text-white' : 'bg-neutral-100 text-ink')}>
                    <Icon className="h-5 w-5" />
                  </span>
                  {allowed && badge > 0 ? (
                    <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-bold', active ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800')}>{badge}</span>
                  ) : null}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold leading-tight sm:text-base">{def.label}</span>
                  <span className={cn('mt-0.5 block text-[11px] leading-snug', active ? 'text-neutral-300' : 'text-neutral-500')}>
                    {allowed ? def.description : 'Not allowed for your role'}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {allowedActions.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-neutral-200 bg-white">
          <EmptyState icon={Package} title="No warehouse actions for your role" description="Ask an administrator to give your role stock, picking, packing or counting access." />
        </div>
      ) : (
        <div ref={actionPanelRef} className="mt-4 scroll-mt-20 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
          <div className="mb-3 flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-ink"><ActionIcon className="h-5 w-5" /></span>
            <div className="min-w-0">
              <h2 className="text-lg font-bold leading-tight text-ink">{actionDef.title}</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-neutral-500">
                {action === 'receive' && 'Scan each received item, confirm the quantity, then save. Stock updates at once.'}
                {action === 'pick' && 'Select an order, scan every item, and confirm each scan. Wrong SKUs are rejected.'}
                {action === 'pack' && 'Select a picked order, scan every item again, and confirm each scan before packing.'}
                {action === 'count' && 'Select a draft count session, scan each unit, and confirm. Counts post to stock only after approval.'}
              </p>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            {/* Context column: order queue, count sessions or receive reference */}
            <div className="min-w-0 space-y-3">
              {action === 'receive' ? (
                <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5">
                  <label htmlFor="ws-receive-ref" className="field-label">Purchase reference (optional)</label>
                  <input
                    id="ws-receive-ref"
                    value={state.receiveRef}
                    onChange={(e) => setState((prev) => ({ ...prev, receiveRef: e.target.value.slice(0, 120) }))}
                    placeholder="Invoice / GRN number"
                    className="h-12 w-full rounded-lg border border-neutral-200 bg-white px-3 text-base text-ink focus:border-neutral-400 focus:outline-none focus:ring-2 focus:ring-ink/10"
                    autoComplete="off"
                  />
                  <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">Keep it blank for a simple receipt. The date is saved as today.</p>
                  {!canReadInventory ? null : (
                    <p className="mt-2 text-xs text-neutral-600">
                      Need a full purchase bill? <Link href="/stock-in" className="inline-flex min-h-[44px] items-center font-semibold text-ink underline underline-offset-2">Open Purchase / Stock In</Link>
                    </p>
                  )}
                </div>
              ) : null}

              {action === 'pick' || action === 'pack' ? (
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-ink">{action === 'pick' ? 'Orders to pick' : 'Orders to pack'}</h3>
                    <button
                      type="button"
                      onClick={() => void loadQueues()}
                      disabled={queuesLoading}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-neutral-200 px-3 text-xs font-semibold text-ink hover:bg-neutral-50 disabled:opacity-50"
                    >
                      <RefreshCw className={cn('h-3.5 w-3.5', queuesLoading && 'animate-spin')} /> Refresh
                    </button>
                  </div>
                  {queuesError ? (
                    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                      <p className="break-words">{queuesError}</p>
                      <button type="button" onClick={() => void loadQueues()} className="mt-2 inline-flex min-h-[44px] items-center rounded-lg border border-red-300 bg-white px-3 text-xs font-semibold text-red-800">Try again</button>
                    </div>
                  ) : queuesLoading && activeQueue.length === 0 ? (
                    <div className="space-y-2" aria-label="Loading orders">
                      {Array.from({ length: 3 }).map((_, i) => (
                        <div key={i} className="h-[104px] animate-pulse rounded-xl bg-neutral-100" />
                      ))}
                    </div>
                  ) : activeQueue.length === 0 ? (
                    <EmptyState
                      icon={action === 'pick' ? ClipboardCheck : PackageCheck}
                      title={action === 'pick' ? 'No orders to pick' : 'No orders to pack'}
                      description={action === 'pick' ? 'Reserve a NEW order on the Orders page first.' : 'Complete picking for an order to move it into packing.'}
                      action={<Link href="/orders" className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-ink px-4 text-sm font-semibold text-white">Open Orders</Link>}
                    />
                  ) : (
                    <ul className="space-y-2.5">
                      {activeQueue.map((order) => (
                        <li key={order.id}>
                          <OrderCard
                            order={order}
                            orderAction={action}
                            active={selectedOrder?.id === order.id}
                            onSelect={() => selectOrder(action, order.id)}
                          />
                        </li>
                      ))}
                    </ul>
                  )}

                  {selectedOrder ? (
                    <div className="mt-3 rounded-xl border border-ink/15 bg-neutral-50 p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="font-mono text-xs font-bold text-ink">{selectedOrder.orderNumber}</p>
                        <span className="text-xs text-neutral-500">
                          {orderProgress(selectedOrder, action).done}/{orderProgress(selectedOrder, action).total} {action === 'pick' ? 'picked' : 'packed'}
                        </span>
                      </div>
                      <ul className="space-y-2">
                        {selectedOrder.items.map((item) => {
                          const done = action === 'pick' ? item.pickedQty : item.packedQty;
                          const complete = done >= item.quantity;
                          const loc = shortLocation(item.variant?.location);
                          return (
                            <li key={item.id} className={cn('rounded-lg border px-3 py-2 text-sm', complete ? 'border-emerald-200 bg-emerald-50' : 'border-neutral-200 bg-white')}>
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-ink">{item.productNameSnapshot}</p>
                                  <p className="truncate font-mono text-[11px] text-neutral-500">{item.skuSnapshot} · {item.variantLabelSnapshot}</p>
                                  <p className="mt-1 flex items-start gap-1 text-[11px] font-semibold text-amber-900">
                                    <MapPin className="mt-0.5 h-3 w-3 shrink-0" />{loc ?? 'Location not assigned'}
                                  </p>
                                </div>
                                <span className={cn('shrink-0 text-sm font-bold tabular-nums', complete ? 'text-emerald-700' : 'text-ink')}>{done}/{item.quantity}</span>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {action === 'count' ? (
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-ink">Draft stock counts</h3>
                    <button
                      type="button"
                      onClick={() => void loadCounts()}
                      disabled={countsLoading}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-neutral-200 px-3 text-xs font-semibold text-ink hover:bg-neutral-50 disabled:opacity-50"
                    >
                      <RefreshCw className={cn('h-3.5 w-3.5', countsLoading && 'animate-spin')} /> Refresh
                    </button>
                  </div>
                  {countsError ? (
                    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                      <p className="break-words">{countsError}</p>
                      <button type="button" onClick={() => void loadCounts()} className="mt-2 inline-flex min-h-[44px] items-center rounded-lg border border-red-300 bg-white px-3 text-xs font-semibold text-red-800">Try again</button>
                    </div>
                  ) : countsLoading && counts.length === 0 ? (
                    <div className="space-y-2" aria-label="Loading stock counts">
                      {Array.from({ length: 2 }).map((_, i) => (
                        <div key={i} className="h-[64px] animate-pulse rounded-xl bg-neutral-100" />
                      ))}
                    </div>
                  ) : counts.length === 0 ? (
                    <EmptyState
                      icon={ListChecks}
                      title="No draft stock count"
                      description="Create a stock count on the Inventory page, then return here to scan."
                      action={<Link href="/inventory" className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-ink px-4 text-sm font-semibold text-white">Open Inventory</Link>}
                    />
                  ) : (
                    <ul className="space-y-2">
                      {counts.map((c) => {
                        const active = state.selectedCountId === c.id;
                        return (
                          <li key={c.id}>
                            <button
                              type="button"
                              onClick={() => selectCount(c.id)}
                              aria-pressed={active}
                              className={cn(
                                'flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors',
                                active ? 'border-ink bg-ink text-white' : 'border-neutral-200 bg-white text-ink hover:border-neutral-400',
                              )}
                            >
                              <span className="min-w-0">
                                <span className="block font-mono text-xs font-bold">{c.countNumber}</span>
                                <span className={cn('mt-0.5 block truncate text-xs', active ? 'text-neutral-300' : 'text-neutral-500')}>
                                  {c.warehouse?.name ?? 'Warehouse'} · {c._count?.items ?? 0} SKU(s)
                                </span>
                              </span>
                              <ChevronRight className={cn('h-4 w-4 shrink-0', active ? 'text-white' : 'text-neutral-400')} />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>

            {/* Scan column */}
            <div className="min-w-0 space-y-3">
              {state.pending && state.pending.action === action ? (
                <div className="rounded-xl border-2 border-ink/20 bg-neutral-50 p-3.5" aria-live="polite">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">Confirm quantity</p>
                    <button
                      type="button"
                      onClick={cancelPending}
                      className="min-h-[44px] rounded-lg px-2 text-xs font-semibold text-neutral-600 underline underline-offset-2 hover:text-ink"
                    >
                      Cancel
                    </button>
                  </div>

                  {state.pending.preview ? (
                    <div className="mt-1 flex gap-3">
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-neutral-200 bg-white">
                        {state.pending.preview.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={state.pending.preview.imageUrl} alt={state.pending.preview.productName} className="h-full w-full object-cover" loading="lazy" decoding="async" />
                        ) : <Package className="h-6 w-6 text-neutral-300" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-ink">{state.pending.preview.productName}</p>
                        <p className="font-mono text-xs font-semibold text-neutral-700">{state.pending.preview.sku}</p>
                        <p className="text-xs text-neutral-500">{state.pending.preview.variant}</p>
                        <p className="mt-0.5 text-xs text-neutral-600">
                          Available: <span className="font-bold tabular-nums text-ink">{state.pending.preview.available ?? 0}</span>
                        </p>
                        <p className="mt-0.5 flex items-start gap-1 text-[11px] text-neutral-500">
                          <MapPin className="mt-0.5 h-3 w-3 shrink-0" />{state.pending.preview.location ?? 'Location not assigned'}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1">
                      <p className="text-sm font-semibold text-ink">Scanned code</p>
                      <p className="break-all font-mono text-base font-bold text-ink">{state.pending.code}</p>
                      <p className="mt-1 text-xs text-neutral-500">The order or count check happens when you save.</p>
                    </div>
                  )}

                  {state.pending.targetLabel ? (
                    <p className="mt-2 rounded-lg bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-700">{state.pending.targetLabel}</p>
                  ) : null}

                  <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-neutral-600">Quantity</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPendingQuantity(state.pending!.quantity - 1)}
                        disabled={submitting || state.pending.quantity <= 1}
                        aria-label="Decrease quantity"
                        className="flex h-12 w-12 items-center justify-center rounded-xl border border-neutral-300 bg-white text-ink hover:bg-neutral-100 disabled:opacity-40"
                      >
                        <Minus className="h-5 w-5" />
                      </button>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={10000}
                        step={1}
                        aria-label="Quantity"
                        value={state.pending.quantity}
                        onChange={(e) => setPendingQuantity(e.target.value === '' ? 1 : Number(e.target.value))}
                        disabled={submitting}
                        className="h-12 w-16 rounded-xl border border-neutral-300 bg-white text-center text-lg font-bold tabular-nums text-ink focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10"
                      />
                      <button
                        type="button"
                        onClick={() => setPendingQuantity(state.pending!.quantity + 1)}
                        disabled={submitting || state.pending.quantity >= 10000}
                        aria-label="Increase quantity"
                        className="flex h-12 w-12 items-center justify-center rounded-xl border border-neutral-300 bg-white text-ink hover:bg-neutral-100 disabled:opacity-40"
                      >
                        <Plus className="h-5 w-5" />
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void confirmPending()}
                    disabled={submitting}
                    className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-ink px-4 text-sm font-bold text-white hover:bg-neutral-800 disabled:opacity-60"
                  >
                    {submitting ? <Spinner className="h-4 w-4 border-white/40 border-t-white" /> : <CheckCircle2 className="h-4 w-4" />}
                    {submitting ? 'Saving…' : `Confirm & save ${state.pending.quantity} unit${state.pending.quantity === 1 ? '' : 's'}`}
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void checkScan(scanInput);
                  }}
                  className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5"
                >
                  <label htmlFor="ws-scan-input" className="field-label">Scan barcode or type SKU</label>
                  <div className="flex gap-2">
                    <div className="relative min-w-0 flex-1">
                      <ScanLine className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-neutral-500" />
                      <input
                        ref={inputRef}
                        id="ws-scan-input"
                        value={scanInput}
                        onChange={(e) => setScanInput(e.target.value)}
                        placeholder="Scan or type code"
                        className="h-12 w-full rounded-xl border border-neutral-200 bg-white pl-10 pr-3 font-mono text-base font-semibold uppercase placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:normal-case placeholder:text-neutral-400 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10"
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        enterKeyHint="search"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setCameraOpen(true)}
                      aria-label="Scan with camera"
                      title="Scan with camera"
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-neutral-200 bg-white text-ink hover:bg-neutral-100"
                    >
                      <Camera className="h-5 w-5" />
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="mt-2 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-ink px-4 text-sm font-bold text-white hover:bg-neutral-800 disabled:opacity-60"
                  >
                    {checking ? <Spinner className="h-4 w-4 border-white/40 border-t-white" /> : <ScanLine className="h-4 w-4" />}
                    {checking ? 'Checking…' : 'Check scan'}
                  </button>
                  <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">
                    A USB or Bluetooth scanner sends Enter automatically. You can also use the camera or type the code.
                  </p>
                </form>
              )}

              {/* Feedback */}
              {state.feedback ? (
                state.feedback.tone === 'error' ? (
                  <div role="alert" className="rounded-xl border-2 border-red-500 bg-red-50 p-3.5 text-red-900">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-red-600" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold uppercase tracking-wide text-red-700">{state.feedback.title}</p>
                        <p className="mt-1 break-words text-sm">{state.feedback.message}</p>
                        {state.feedback.code && state.feedback.code === 'WRONG_SKU' ? (
                          <p className="mt-1.5 text-xs font-medium">Put this item aside and scan the correct SKU from the order list.</p>
                        ) : null}
                        <p className="mt-1.5 text-[11px] text-red-700">{timeLabel(state.feedback.at)}</p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div role="status" aria-live="polite" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-900">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold">{state.feedback.title}</p>
                        <p className="mt-0.5 break-words text-sm">{state.feedback.message}</p>
                        <p className="mt-1.5 text-[11px] text-emerald-700">{timeLabel(state.feedback.at)}</p>
                        {state.feedback.advanceToPackId && allowedActions.includes('pack') ? (
                          <button
                            type="button"
                            onClick={() => startPacking(state.feedback!.advanceToPackId!)}
                            className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 text-sm font-semibold text-white hover:bg-emerald-800"
                          >
                            Pack this order <ArrowRight className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                )
              ) : null}

              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-500">
                <span>{state.sessionCount} scan{state.sessionCount === 1 ? '' : 's'} saved this session</span>
                <span className="inline-flex items-center gap-1"><History className="h-3 w-3" /> Saved on this device</span>
              </p>

              {state.recent.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-neutral-500">Recent scans</p>
                  <ul className="space-y-1.5">
                    {state.recent.slice(0, 5).map((entry) => (
                      <li key={entry.id} className="flex items-center justify-between gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs">
                        <span className="flex min-w-0 items-center gap-2">
                          {entry.tone === 'success'
                            ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                            : <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />}
                          <span className="min-w-0">
                            <span className="block truncate font-mono font-semibold text-ink">{entry.code}</span>
                            <span className="block truncate text-neutral-500">{entry.title}</span>
                          </span>
                        </span>
                        <span className="shrink-0 text-[11px] text-neutral-400">{timeLabel(entry.at)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Inventory cards */}
      {canReadInventory ? (
        <section className="mt-6" aria-labelledby="workspace-inventory-heading">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="workspace-inventory-heading" className="text-lg font-bold text-ink">Inventory</h2>
              <p className="text-xs text-neutral-500">Live stock and rack/bin location for each SKU.</p>
            </div>
            <Link href="/inventory" className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-ink underline underline-offset-2">
              Full inventory <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mb-3 flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input
                type="search"
                value={inventorySearch}
                onChange={(e) => setInventorySearch(e.target.value)}
                placeholder="Search product, SKU or location"
                aria-label="Search inventory"
                className="h-12 w-full rounded-xl border border-neutral-200 bg-white pl-9 pr-3 text-base text-ink placeholder:text-sm placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none focus:ring-2 focus:ring-ink/10"
              />
            </div>
            <button
              type="button"
              onClick={() => setInventoryReloadKey((k) => k + 1)}
              disabled={inventoryLoading}
              aria-label="Refresh inventory"
              title="Refresh inventory"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-neutral-200 bg-white text-ink hover:bg-neutral-50 disabled:opacity-50"
            >
              <RefreshCw className={cn('h-5 w-5', inventoryLoading && 'animate-spin')} />
            </button>
          </div>

          {inventoryError ? (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <p className="break-words">{inventoryError}</p>
              <button
                type="button"
                onClick={() => setInventoryReloadKey((k) => k + 1)}
                className="mt-2 inline-flex min-h-[44px] items-center rounded-lg border border-red-300 bg-white px-3 text-xs font-semibold text-red-800"
              >
                Try again
              </button>
            </div>
          ) : inventoryLoading && inventory.length === 0 ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Loading inventory">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-[172px] animate-pulse rounded-2xl bg-neutral-100" />
              ))}
            </div>
          ) : inventory.length === 0 ? (
            <div className="rounded-2xl border border-neutral-200 bg-white">
              <EmptyState
                icon={Package}
                title={inventorySearch.trim() ? 'No matching items' : 'No inventory items yet'}
                description={inventorySearch.trim() ? 'Check the spelling or search by SKU, product name or location.' : 'Add products and variants to see stock here.'}
              />
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {inventory.map((item) => <InventoryCard key={item.id} item={item} />)}
              </div>
              <p className="mt-2 text-[11px] text-neutral-500">
                Showing {inventory.length} of {inventoryTotal || inventory.length} item{inventoryTotal === 1 ? '' : 's'}
                {inventorySearch.trim() ? ` for “${inventorySearch.trim()}”` : ''}
              </p>
            </>
          )}
        </section>
      ) : null}

      {cameraOpen ? (
        <CameraScannerDialog
          open
          busy={busy}
          onClose={() => { setCameraOpen(false); refocusInput(); }}
          onDetected={(text) => { setCameraOpen(false); void checkScan(text); }}
        />
      ) : null}
    </div>
  );
}

function OrderCard({ order, orderAction, active, onSelect }: { order: WorkspaceOrder; orderAction: 'pick' | 'pack'; active: boolean; onSelect: () => void }) {
  const progress = orderProgress(order, orderAction);
  const next = orderNextAction(order, orderAction);
  return (
    <article
      className={cn(
        'rounded-xl border-2 bg-white transition-colors',
        active ? 'border-ink shadow-sm' : 'border-neutral-200',
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={active}
        className="block min-h-[44px] w-full rounded-xl p-3.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ink/30"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-mono text-xs font-bold text-ink">{order.orderNumber}</p>
            <p className="mt-0.5 truncate text-sm font-semibold text-ink">{order.customer?.name ?? 'Customer'}</p>
            <p className="mt-0.5 truncate text-xs text-neutral-500">
              {order.channel?.name ?? 'Order'} · {progress.total} unit{progress.total === 1 ? '' : 's'} · {progress.lines} line{progress.lines === 1 ? '' : 's'}
            </p>
          </div>
          <Badge variant={statusVariant(order.status)}>{order.status}</Badge>
        </div>
        <div className="mt-2.5 flex items-center gap-2">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-neutral-100" role="presentation">
            <div className={cn('h-full rounded-full', progress.complete ? 'bg-emerald-600' : 'bg-ink')} style={{ width: `${progress.percent}%` }} />
          </div>
          <span className="shrink-0 text-xs font-bold tabular-nums text-ink">{progress.done}/{progress.total}</span>
        </div>
        <p className={cn('mt-2 text-xs font-semibold', progress.complete ? 'text-emerald-700' : 'text-neutral-700')}>
          Next: {next.label}
        </p>
      </button>
      {next.href ? (
        <div className="px-3.5 pb-3">
          <Link
            href={next.href}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 text-xs font-semibold text-ink hover:bg-neutral-100"
          >
            {orderAction === 'pick' ? 'Move to packing' : 'Open order to dispatch'} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : null}
    </article>
  );
}

function InventoryCard({ item }: { item: InventoryCardItem }) {
  const out = item.available <= 0;
  const low = !out && item.available <= item.reorderLevel;
  return (
    <article className="flex flex-col rounded-2xl border border-neutral-200 bg-white p-3.5">
      <div className="flex gap-3">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100">
          {item.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.imageUrl} alt={item.productName} className="h-full w-full object-cover" loading="lazy" decoding="async" />
          ) : <Package className="h-6 w-6 text-neutral-300" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-semibold leading-snug text-ink">{item.productName}</p>
          <p className="mt-0.5 break-all font-mono text-xs font-semibold text-neutral-700">{item.sku}</p>
          <p className="mt-0.5 text-xs text-neutral-500">{item.colour} / {item.size}</p>
        </div>
      </div>

      <div className="mt-3 flex items-end justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">Available stock</p>
          <p className={cn('text-2xl font-bold leading-tight tabular-nums', out ? 'text-red-600' : low ? 'text-amber-600' : 'text-ink')}>{item.available}</p>
        </div>
        <Badge variant={out ? 'danger' : low ? 'warning' : 'success'}>{out ? 'Out of stock' : low ? 'Low stock' : 'In stock'}</Badge>
      </div>

      <p className="mt-2.5 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900">
        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 break-words">{item.location ?? 'Location not assigned'}</span>
      </p>

      <Link
        href={`/variants/${item.id}`}
        className="mt-2 inline-flex min-h-[44px] items-center justify-between rounded-lg px-1 text-xs font-semibold text-ink hover:underline"
      >
        View variant details <ChevronRight className="h-4 w-4" />
      </Link>
    </article>
  );
}
