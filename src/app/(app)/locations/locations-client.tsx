'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { MapPin, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { buildLocationCode, formatLocation } from '@/lib/location';

interface LocationRow {
  id: string; code: string; rack: string | null; shelf: string | null; bin: string | null; description: string | null; isActive: boolean;
  warehouse: { id: string; code: string; name: string };
  _count: { variants: number };
}
interface WarehouseRow { id: string; code: string; name: string }
interface VariantRow {
  id: string; sku: string; productName: string; designCode: string; colour: string; size: string;
  locationId: string | null; location: string | null;
}
interface ListData { items: VariantRow[]; total: number; page: number; pageSize: number; search: string; locationId: string }

export function LocationsClient({ initial, locations: initialLocations, warehouses, canManage }: {
  initial: ListData; locations: LocationRow[]; warehouses: WarehouseRow[]; canManage: boolean;
}) {
  const [locations, setLocations] = React.useState(initialLocations);
  const router = useRouter();
  const { toast } = useToast();
  const [search, setSearch] = React.useState(initial.search);
  const [locationFilter, setLocationFilter] = React.useState(initial.locationId);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<LocationRow | null>(null);
  const [deleting, setDeleting] = React.useState<LocationRow | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [items, setItems] = React.useState(initial.items);
  const [assigning, setAssigning] = React.useState<string | null>(null);
  const [assignError, setAssignError] = React.useState('');

  React.useEffect(() => { setItems(initial.items); }, [initial.items]);
  React.useEffect(() => { setLocations(initialLocations); }, [initialLocations]);

  function navigate(page = 1, next?: { search?: string; locationId?: string }) {
    const params = new URLSearchParams();
    const s = next?.search ?? search;
    const loc = next?.locationId ?? locationFilter;
    if (s) params.set('search', s);
    if (loc) params.set('locationId', loc);
    if (page > 1) params.set('page', String(page));
    router.push(`/locations${params.toString() ? `?${params.toString()}` : ''}`);
  }

  async function assign(variant: VariantRow, locationId: string) {
    setAssigning(variant.id);
    setAssignError('');
    // Optimistic update: reflect the new picking location immediately.
    const match = locationId ? locations.find((l) => l.id === locationId) : null;
    const nextLocation = match ? formatLocation(match) : null;
    setItems((prev) => prev.map((v) => v.id === variant.id ? { ...v, locationId: locationId || null, location: nextLocation } : v));
    try {
      await apiFetch(`/api/variants/${variant.id}`, { method: 'PUT', json: { locationId: locationId || null } });
      toast(locationId ? `${variant.sku} assigned to its picking location.` : `${variant.sku} location cleared.`, 'success');
      router.refresh();
    } catch (e) {
      setItems((prev) => prev.map((v) => v.id === variant.id ? { ...v, locationId: variant.locationId, location: variant.location } : v));
      const message = e instanceof Error ? e.message : 'Could not save the picking location.';
      setAssignError(message);
      toast(message, 'error');
    } finally {
      setAssigning(null);
    }
  }

  async function removeLocation() {
    if (!deleting) return;
    setBusy(true);
    try {
      await apiFetch(`/api/locations/${deleting.id}`, { method: 'DELETE' });
      toast(`Location ${deleting.code} deleted.`, 'success');
      setDeleting(null);
      router.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not delete the location.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(loc: LocationRow) {
    setBusy(true);
    const next = !loc.isActive;
    // Optimistic toggle.
    setLocations((prev) => prev.map((l) => l.id === loc.id ? { ...l, isActive: next } : l));
    try {
      await apiFetch(`/api/locations/${loc.id}`, { method: 'PATCH', json: { isActive: next } });
      toast(`${loc.code} is now ${next ? 'active' : 'inactive'}.`, 'success', {
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              await apiFetch(`/api/locations/${loc.id}`, { method: 'PATCH', json: { isActive: loc.isActive } });
              setLocations((prev) => prev.map((l) => l.id === loc.id ? { ...l, isActive: loc.isActive } : l));
              toast(`${loc.code} restored.`, 'success');
              router.refresh();
            } catch (e) {
              toast(e instanceof Error ? e.message : 'Could not undo.', 'error');
            }
          },
        },
      });
      router.refresh();
    } catch (e) {
      // Revert on failure.
      setLocations((prev) => prev.map((l) => l.id === loc.id ? { ...l, isActive: loc.isActive } : l));
      toast(e instanceof Error ? e.message : 'Could not update the location.', 'error');
    } finally {
      setBusy(false);
    }
  }

  const pages = Math.max(1, Math.ceil(initial.total / initial.pageSize));

  return (
    <div>
      <PageHeader
        title="Rack & Bin Locations"
        description="Define rack, shelf and bin locations. Assign each footwear SKU to its exact picking location for the scanner and picking screens."
        actions={canManage ? <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> Add location</Button> : null}
      />

      <Card className="mb-5">
        <CardHeader className="pb-2.5">
          <CardTitle className="text-sm">Locations</CardTitle>
          <CardDescription className="text-xs">Each location has a rack, shelf and bin. Inactive locations stay on old records but cannot be assigned to new SKUs.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          {locations.length === 0 ? (
            <EmptyState icon={MapPin} title="No locations yet" description="Add a rack, shelf and bin location to start assigning SKUs." />
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Location code</th>
                    <th>Warehouse</th>
                    <th>Rack</th>
                    <th>Shelf</th>
                    <th>Bin</th>
                    <th>Description</th>
                    <th className="text-right">SKUs</th>
                    <th>Status</th>
                    {canManage ? <th className="text-right">Actions</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {locations.map((loc) => (
                    <tr key={loc.id} className={loc.isActive ? undefined : 'opacity-60'}>
                      <td className="whitespace-nowrap font-mono text-xs font-bold">{loc.code}</td>
                      <td className="whitespace-nowrap">{loc.warehouse.code} · {loc.warehouse.name}</td>
                      <td>{loc.rack ?? <span className="text-neutral-400">—</span>}</td>
                      <td>{loc.shelf ?? <span className="text-neutral-400">—</span>}</td>
                      <td>{loc.bin ?? <span className="text-neutral-400">—</span>}</td>
                      <td className="text-xs text-neutral-600">{loc.description || '—'}</td>
                      <td className="text-right tabular-nums">{loc._count.variants}</td>
                      <td><Badge variant={loc.isActive ? 'success' : 'muted'}>{loc.isActive ? 'Active' : 'Inactive'}</Badge></td>
                      {canManage ? (
                        <td>
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="secondary" onClick={() => { setEditing(loc); setFormOpen(true); }}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                            <Button size="sm" variant="ghost" disabled={busy} onClick={() => toggleActive(loc)}>{loc.isActive ? 'Deactivate' : 'Activate'}</Button>
                            <Button size="icon" variant="ghost" disabled={busy} onClick={() => setDeleting(loc)} aria-label={`Delete ${loc.code}`} title="Delete"><Trash2 className="text-red-600" /></Button>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2.5">
          <CardTitle className="text-sm">Assign SKUs to picking locations</CardTitle>
          <CardDescription className="text-xs">Choose the exact rack, shelf and bin for each SKU. The picking location appears on the scanner and picking screens.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="mb-4 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); navigate(1); }}>
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search SKU, product name or design code" className="pl-9" aria-label="Search SKUs" />
            </div>
            <Select value={locationFilter} onChange={(e) => { setLocationFilter(e.target.value); navigate(1, { locationId: e.target.value }); }} className="w-[220px]" aria-label="Filter by location">
              <option value="">All locations</option>
              <option value="unassigned">Not assigned</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{formatLocation(l)}</option>)}
            </Select>
            <Button type="submit" variant="secondary">Search</Button>
            {search || locationFilter ? <Button type="button" variant="ghost" onClick={() => { setSearch(''); setLocationFilter(''); router.push('/locations'); }}>Clear</Button> : null}
          </form>

          {assignError ? <Alert variant="error" className="mb-3">{assignError}</Alert> : null}

          {items.length === 0 ? (
            <EmptyState icon={MapPin} title="No SKUs found" description="Try a different search or add variants on the Product Variants page." />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-neutral-200">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Product</th>
                    <th>Colour / Size</th>
                    <th>Current picking location</th>
                    <th>Assign location</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((v) => (
                    <tr key={v.id}>
                      <td className="whitespace-nowrap font-mono text-xs font-bold">{v.sku}</td>
                      <td>
                        <p className="font-semibold">{v.productName}</p>
                        <p className="text-xs text-neutral-500">Design {v.designCode}</p>
                      </td>
                      <td className="whitespace-nowrap">{v.colour}<br /><span className="text-xs text-neutral-500">{v.size}</span></td>
                      <td className="whitespace-nowrap text-xs">
                        {v.location ? <span className="inline-flex items-center gap-1 font-medium"><MapPin className="h-3.5 w-3.5 text-neutral-400" />{v.location}</span> : <span className="text-neutral-400">Not assigned</span>}
                      </td>
                      <td className="min-w-[220px]">
                        <Select
                          value={v.locationId ?? ''}
                          disabled={!canManage || assigning === v.id}
                          onChange={(e) => void assign(v, e.target.value)}
                          aria-label={`Assign picking location for ${v.sku}`}
                        >
                          <option value="">Not assigned</option>
                          {locations.map((l) => (
                            <option key={l.id} value={l.id} disabled={!l.isActive && l.id !== v.locationId}>
                              {formatLocation(l)}{l.isActive ? '' : ' (inactive)'}
                            </option>
                          ))}
                        </Select>
                        {assigning === v.id ? <p className="mt-1 text-[11px] text-neutral-500">Saving…</p> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-neutral-500">
            <span>Showing {initial.items.length === 0 ? 0 : (initial.page - 1) * initial.pageSize + 1}–{Math.min(initial.page * initial.pageSize, initial.total)} of {initial.total} SKUs</span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" disabled={initial.page <= 1} onClick={() => navigate(initial.page - 1)}>Previous</Button>
              <span className="text-xs">Page {initial.page} of {pages}</span>
              <Button size="sm" variant="secondary" disabled={initial.page >= pages} onClick={() => navigate(initial.page + 1)}>Next</Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {formOpen ? (
        <LocationFormDialog
          key={editing?.id ?? 'new'}
          open={formOpen}
          location={editing}
          warehouses={warehouses}
          onClose={() => setFormOpen(false)}
          onSaved={(msg) => { toast(msg, 'success'); setFormOpen(false); router.refresh(); }}
        />
      ) : null}

      <Dialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete location?"
        description="You can delete only a location with no SKUs and no stock balance."
        size="sm"
        footer={<><Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button><Button variant="destructive" loading={busy} onClick={removeLocation}><Trash2 className="text-red-600" /> Delete location</Button></>}
      >
        <p className="text-sm text-neutral-700">
          <span className="font-mono font-semibold">{deleting?.code}</span> has {deleting?._count.variants ?? 0} SKU(s) assigned. If SKUs use this location, move them first or deactivate the location instead.
        </p>
      </Dialog>
    </div>
  );
}

function LocationFormDialog({ open, location, warehouses, onClose, onSaved }: {
  open: boolean; location: LocationRow | null; warehouses: WarehouseRow[]; onClose: () => void; onSaved: (message: string) => void;
}) {
  const isEdit = Boolean(location);
  const [warehouseId, setWarehouseId] = React.useState(location?.warehouse.id ?? warehouses[0]?.id ?? '');
  const [rack, setRack] = React.useState(location?.rack ?? '');
  const [shelf, setShelf] = React.useState(location?.shelf ?? '');
  const [bin, setBin] = React.useState(location?.bin ?? '');
  const [description, setDescription] = React.useState(location?.description ?? '');
  const [isActive, setIsActive] = React.useState(location?.isActive ?? true);
  const [error, setError] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  const previewCode = buildLocationCode(rack, shelf, bin);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload = { rack: rack.trim(), shelf: shelf.trim(), bin: bin.trim(), description: description.trim() || null };
      if (isEdit) {
        const res = await apiFetch<{ location: { code: string } }>(`/api/locations/${location!.id}`, { method: 'PATCH', json: { ...payload, isActive } });
        onSaved(`Location ${res.location.code} updated.`);
      } else {
        const res = await apiFetch<{ location: { code: string } }>('/api/locations', { method: 'POST', json: { ...payload, warehouseId, isActive } });
        onSaved(`Location ${res.location.code} created.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the location.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={isEdit ? `Edit location ${location?.code}` : 'Add rack, shelf and bin location'}
      description="The code is built from rack, shelf and bin, for example R1-S2-B3."
      size="md"
    >
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label="Warehouse" htmlFor="loc-warehouse">
          {isEdit ? (
            <div className="rounded-lg bg-neutral-50 px-3.5 py-2.5 text-sm font-medium">{location!.warehouse.code} · {location!.warehouse.name}</div>
          ) : (
            <Select id="loc-warehouse" required value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              <option value="">Select warehouse</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
            </Select>
          )}
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Rack" htmlFor="loc-rack"><Input id="loc-rack" required maxLength={30} value={rack} onChange={(e) => setRack(e.target.value)} placeholder="R1" /></Field>
          <Field label="Shelf" htmlFor="loc-shelf"><Input id="loc-shelf" required maxLength={30} value={shelf} onChange={(e) => setShelf(e.target.value)} placeholder="S2" /></Field>
          <Field label="Bin" htmlFor="loc-bin"><Input id="loc-bin" required maxLength={30} value={bin} onChange={(e) => setBin(e.target.value)} placeholder="B3" /></Field>
        </div>
        <p className="text-xs text-neutral-500">Location code: <span className="font-mono font-semibold text-ink">{previewCode || '—'}</span></p>
        <Field label="Description (optional)" htmlFor="loc-description"><Input id="loc-description" maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Men's sneakers, left wall" /></Field>
        {isEdit ? <label className="flex items-center gap-2 text-sm font-medium"><Checkbox checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Location is active</label> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving}>{isEdit ? 'Save changes' : 'Add location'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
