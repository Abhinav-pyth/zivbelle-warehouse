'use client';

import * as React from 'react';
import Link from 'next/link';
import { ClipboardList, FileDown, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { formatCurrency, formatDate } from '@/lib/utils';

interface PoItem {
  id: string;
  variantId: string;
  quantity: number;
  receivedQty: number;
  unitCost: number;
  variant: { id: string; sku: string; product: { name: string }; colour: { name: string }; size: { label: string } };
}

interface PurchaseOrderRow {
  id: string;
  poNumber: string;
  status: string;
  totalAmount: number;
  orderDate: string;
  expectedDeliveryDate: string | null;
  notes: string | null;
  supplier: { id: string; name: string; phone?: string | null; contactPerson?: string | null };
  createdBy: { name: string } | null;
  approvedBy: { name: string } | null;
  items: PoItem[];
  purchases: { id: string; purchaseNumber: string }[];
}

interface SupplierOption {
  id: string;
  name: string;
}

const STATUS_VARIANT: Record<PurchaseOrderRow['status'], 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  DRAFT: 'neutral',
  APPROVED: 'info',
  PARTIALLY_RECEIVED: 'warning',
  COMPLETED: 'success',
  CANCELLED: 'danger',
};

function dateInput(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

export function PurchaseOrdersClient({ initial, suppliers, canManage, canApprove, canReceive }: {
  initial: PurchaseOrderRow[];
  suppliers: SupplierOption[];
  canManage: boolean;
  canApprove: boolean;
  canReceive: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [receiveFor, setReceiveFor] = React.useState<PurchaseOrderRow | null>(null);
  const [editFor, setEditFor] = React.useState<PurchaseOrderRow | null>(null);
  const [deleteFor, setDeleteFor] = React.useState<PurchaseOrderRow | null>(null);
  const [quantities, setQuantities] = React.useState<Record<string, string>>({});
  const [error, setError] = React.useState('');

  function openReceive(po: PurchaseOrderRow) {
    const next: Record<string, string> = {};
    for (const item of po.items) {
      const remaining = item.quantity - item.receivedQty;
      next[item.id] = remaining > 0 ? String(remaining) : '0';
    }
    setQuantities(next);
    setError('');
    setReceiveFor(po);
  }

  async function approve(id: string) {
    setBusyId(id);
    try {
      await apiFetch(`/api/purchase-orders/${id}/approve`, { method: 'POST' });
      toast('Purchase order approved.', 'success');
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not approve purchase order.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function cancel(id: string) {
    setBusyId(id);
    try {
      await apiFetch(`/api/purchase-orders/${id}/cancel`, { method: 'POST' });
      toast('Purchase order cancelled.', 'success');
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not cancel purchase order.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function removeDraft() {
    if (!deleteFor) return;
    setBusyId(deleteFor.id);
    try {
      await apiFetch(`/api/purchase-orders/${deleteFor.id}`, { method: 'DELETE' });
      toast(`Purchase order ${deleteFor.poNumber} deleted.`, 'success');
      setDeleteFor(null);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete purchase order.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function submitReceive(e: React.FormEvent) {
    e.preventDefault();
    if (!receiveFor) return;
    setError('');
    const items = receiveFor.items
      .map((item) => {
        const qty = Number(quantities[item.id] ?? '0');
        return { variantId: item.variantId, quantity: qty, unitCost: Number(item.unitCost) };
      })
      .filter((item) => item.quantity > 0);

    if (items.length === 0) {
      setError('Enter a quantity greater than zero for at least one item.');
      return;
    }

    setBusyId(receiveFor.id);
    try {
      await apiFetch('/api/purchases', {
        method: 'POST',
        json: {
          supplierId: receiveFor.supplier.id,
          purchaseOrderId: receiveFor.id,
          items,
          recordExpense: false,
        },
      });
      toast('Stock received against the purchase order.', 'success');
      setReceiveFor(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not receive stock.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <PageHeader title="Purchase Orders" description="Approve, edit, cancel and receive draft purchase orders created by the reorder planner." />

      {initial.length === 0 ? (
        <Card>
          <EmptyState
            icon={ClipboardList}
            title="No purchase orders yet"
            description="Start in the Smart Reorder Planner. Select the low-stock items you need, then create draft purchase orders grouped by supplier. Drafts can be edited, approved and received here."
            action={
              <div className="flex flex-col gap-2 sm:flex-row">
                {canManage ? (
                  <Link href="/reorder-planner" className="inline-flex">
                    <Button><Plus /> Create draft purchase order</Button>
                  </Link>
                ) : null}
                <Link href="/reorder-planner" className="inline-flex">
                  <Button variant={canManage ? 'secondary' : 'default'}><Sparkles /> Open Smart Reorder Planner</Button>
                </Link>
              </div>
            }
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {initial.map((po) => {
            const receivedUnits = po.items.reduce((sum, item) => sum + item.receivedQty, 0);
            const totalUnits = po.items.reduce((sum, item) => sum + item.quantity, 0);
            const pdfUrl = `/api/purchase-orders/${po.id}/pdf`;
            const phoneDigits = (po.supplier.phone ?? '').replace(/\D/g, '');
            const shareText = `Hello ${po.supplier.contactPerson || po.supplier.name}, purchase order ${po.poNumber} has ${po.items.length} item(s), ${totalUnits} units, total ${formatCurrency(po.totalAmount)}. Please confirm the order.`;
            return (
              <Card key={po.id}>
                <CardContent className="pt-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-sm font-bold text-ink">{po.poNumber}</p>
                      <p className="text-sm text-neutral-700">{po.supplier.name}</p>
                      <p className="text-xs text-neutral-500">Created {formatDate(po.orderDate, true)}{po.createdBy ? ` by ${po.createdBy.name}` : ''}</p>
                      {po.expectedDeliveryDate ? (
                        <p className="text-xs text-neutral-500">Expected delivery {formatDate(po.expectedDeliveryDate)}</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={STATUS_VARIANT[po.status]}>{po.status.replace('_', ' ')}</Badge>
                      <span className="text-sm font-semibold text-ink">{formatCurrency(po.totalAmount)}</span>
                    </div>
                  </div>

                  {po.notes ? <p className="mt-2 whitespace-pre-line text-sm text-neutral-700">{po.notes}</p> : null}

                  <div className="mt-3 overflow-x-auto">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>SKU</th>
                          <th>Product</th>
                          <th className="text-right">Ordered</th>
                          <th className="text-right">Received</th>
                          <th className="text-right">Remaining</th>
                          <th className="text-right">Unit cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {po.items.map((item) => (
                          <tr key={item.id}>
                            <td className="font-mono text-xs font-bold">{item.variant.sku}</td>
                            <td className="text-sm">{item.variant.product.name} · {item.variant.colour.name} / {item.variant.size.label}</td>
                            <td className="text-right tabular-nums">{item.quantity}</td>
                            <td className="text-right tabular-nums">{item.receivedQty}</td>
                            <td className="text-right tabular-nums">{Math.max(0, item.quantity - item.receivedQty)}</td>
                            <td className="text-right tabular-nums">{formatCurrency(item.unitCost)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-neutral-500">Received {receivedUnits} of {totalUnits} units{po.purchases.length ? ` · ${po.purchases.map((p) => p.purchaseNumber).join(', ')}` : ''}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" onClick={() => window.open(pdfUrl, '_blank', 'noreferrer')}><FileDown /> PDF</Button>
                      {phoneDigits ? (
                        <a
                          href={`https://wa.me/${phoneDigits}?text=${encodeURIComponent(shareText)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-2.5 text-xs font-semibold text-ink hover:bg-neutral-100"
                        >
                          WhatsApp supplier
                        </a>
                      ) : null}
                      {po.status === 'DRAFT' && canManage ? (
                        <Button size="sm" variant="secondary" onClick={() => setEditFor(po)} disabled={busyId === po.id}><Pencil /> Edit</Button>
                      ) : null}
                      {po.status === 'DRAFT' && canApprove ? (
                        <Button size="sm" onClick={() => approve(po.id)} disabled={busyId === po.id}>Approve</Button>
                      ) : null}
                      {canReceive && (po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED') ? (
                        <Button size="sm" variant="secondary" onClick={() => openReceive(po)} disabled={busyId === po.id}>Receive stock</Button>
                      ) : null}
                      {(po.status === 'DRAFT' || po.status === 'APPROVED') && canManage ? (
                        <Button size="sm" variant="ghost" onClick={() => cancel(po.id)} disabled={busyId === po.id}>Cancel</Button>
                      ) : null}
                      {po.status === 'DRAFT' && canManage ? (
                        <Button size="sm" variant="ghost" onClick={() => setDeleteFor(po)} disabled={busyId === po.id} aria-label={`Delete ${po.poNumber}`}><Trash2 className="text-red-600" /> Delete</Button>
                      ) : null}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {editFor ? (
        <EditPurchaseOrderDialog
          key={editFor.id}
          po={editFor}
          suppliers={suppliers}
          onClose={() => setEditFor(null)}
          onSaved={(message) => {
            toast(message, 'success');
            setEditFor(null);
            router.refresh();
          }}
        />
      ) : null}

      <Dialog open={Boolean(deleteFor)} onClose={() => setDeleteFor(null)} title="Delete draft purchase order?" description="This removes the draft and its lines. Stock is not changed." size="sm"
        footer={<><Button variant="secondary" onClick={() => setDeleteFor(null)}>Cancel</Button><Button variant="destructive" loading={busyId === deleteFor?.id} onClick={removeDraft}><Trash2 /> Delete draft</Button></>}>
        <p className="text-sm text-neutral-700">Delete <span className="font-mono font-semibold">{deleteFor?.poNumber}</span>? This cannot be undone.</p>
      </Dialog>

      {receiveFor ? (
        <Dialog open onClose={() => setReceiveFor(null)} title={`Receive ${receiveFor.poNumber}`} description={receiveFor.supplier.name} size="lg">
          <form onSubmit={submitReceive} className="space-y-4">
            {error ? <Alert variant="error">{error}</Alert> : null}
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Remaining</th>
                    <th>Receive now</th>
                  </tr>
                </thead>
                <tbody>
                  {receiveFor.items.map((item) => (
                    <tr key={item.id}>
                      <td className="font-mono text-xs font-bold">{item.variant.sku}</td>
                      <td className="tabular-nums">{Math.max(0, item.quantity - item.receivedQty)}</td>
                      <td>
                        <Input
                          type="number"
                          min={0}
                          max={Math.max(0, item.quantity - item.receivedQty)}
                          value={quantities[item.id] ?? '0'}
                          onChange={(e) => setQuantities((prev) => ({ ...prev, [item.id]: e.target.value }))}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setReceiveFor(null)}>Cancel</Button>
              <Button type="submit" loading={busyId === receiveFor.id}>Receive stock</Button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </div>
  );
}

function EditPurchaseOrderDialog({ po, suppliers, onClose, onSaved }: {
  po: PurchaseOrderRow;
  suppliers: SupplierOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [supplierId, setSupplierId] = React.useState(po.supplier.id);
  const [expectedDeliveryDate, setExpectedDeliveryDate] = React.useState(dateInput(po.expectedDeliveryDate));
  const [notes, setNotes] = React.useState(po.notes ?? '');
  const [items, setItems] = React.useState(
    po.items.map((item) => ({ id: item.id, sku: item.variant.sku, name: `${item.variant.product.name} · ${item.variant.colour.name} / ${item.variant.size.label}`, quantity: String(item.quantity), unitCost: String(item.unitCost) })),
  );
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const supplierOptions = suppliers.some((s) => s.id === po.supplier.id) ? suppliers : [{ id: po.supplier.id, name: po.supplier.name }, ...suppliers];
  const total = items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unitCost) || 0), 0);

  function updateItem(id: string, field: 'quantity' | 'unitCost', value: string) {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, [field]: value } : item)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (items.length === 0) {
      setError('A purchase order needs at least one item.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>(`/api/purchase-orders/${po.id}`, {
        method: 'PATCH',
        json: {
          supplierId,
          expectedDeliveryDate: expectedDeliveryDate || null,
          notes: notes.trim() || null,
          items: items.map((item) => ({ id: item.id, quantity: Number(item.quantity), unitCost: Number(item.unitCost) })),
        },
      });
      onSaved(res.message || 'Purchase order updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update purchase order.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={`Edit ${po.poNumber}`} description="Changes apply to the draft only. Total amount is recalculated." size="lg">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Supplier" htmlFor="po-supplier">
            <Select id="po-supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              {supplierOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Expected delivery date" htmlFor="po-delivery">
            <Input id="po-delivery" type="date" value={expectedDeliveryDate} onChange={(e) => setExpectedDeliveryDate(e.target.value)} />
          </Field>
          <Field label="Notes for the supplier" htmlFor="po-notes" className="sm:col-span-2">
            <Textarea id="po-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>Product</th>
                <th className="text-right">Quantity</th>
                <th className="text-right">Unit cost</th>
                <th className="text-right">Line total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="font-mono text-xs font-bold">{item.sku}</td>
                  <td className="text-sm">{item.name}</td>
                  <td className="text-right">
                    <Input type="number" min={1} step={1} value={item.quantity} onChange={(e) => updateItem(item.id, 'quantity', e.target.value)} aria-label={`Quantity for ${item.sku}`} className="w-24 text-right" />
                  </td>
                  <td className="text-right">
                    <Input type="number" min={0} step="0.01" value={item.unitCost} onChange={(e) => updateItem(item.id, 'unitCost', e.target.value)} aria-label={`Unit cost for ${item.sku}`} className="w-28 text-right" />
                  </td>
                  <td className="text-right tabular-nums">{formatCurrency((Number(item.quantity) || 0) * (Number(item.unitCost) || 0))}</td>
                  <td>
                    <Button type="button" size="icon" variant="ghost" onClick={() => setItems((prev) => prev.filter((row) => row.id !== item.id))} aria-label={`Remove ${item.sku}`}><Trash2 className="text-red-600" /></Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-right text-sm font-semibold text-ink">New total: {formatCurrency(total)}</p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Save changes</Button>
        </div>
      </form>
    </Dialog>
  );
}
