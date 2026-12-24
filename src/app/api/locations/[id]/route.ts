import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson, clientIp } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';
import { buildLocationCode } from '@/lib/location';
import { CACHE_TAGS, dropCache } from '@/lib/server-cache';

const updateSchema = z.object({
  rack: z.string().trim().min(1, 'Enter the rack.').max(30).optional(),
  shelf: z.string().trim().min(1, 'Enter the shelf.').max(30).optional(),
  bin: z.string().trim().min(1, 'Enter the bin.').max(30).optional(),
  description: z.string().trim().max(200).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'variants.write' });
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    const existing = await prisma.warehouseLocation.findUnique({ where: { id }, include: { warehouse: { select: { code: true, name: true } } } });
    if (!existing) throw new ApiError(404, 'Location not found.', 'LOCATION_NOT_FOUND');
    const rack = body.rack?.trim() ?? existing.rack ?? '';
    const shelf = body.shelf?.trim() ?? existing.shelf ?? '';
    const bin = body.bin?.trim() ?? existing.bin ?? '';
    const partsChanged = body.rack !== undefined || body.shelf !== undefined || body.bin !== undefined;
    const nextCode = partsChanged && rack && shelf && bin ? buildLocationCode(rack, shelf, bin) : existing.code;
    if (nextCode !== existing.code) {
      const duplicate = await prisma.warehouseLocation.findUnique({
        where: { warehouseId_code: { warehouseId: existing.warehouseId, code: nextCode } },
      });
      if (duplicate && duplicate.id !== existing.id) {
        throw new ApiError(409, `Location ${nextCode} already exists in ${existing.warehouse.name}.`, 'DUPLICATE_LOCATION');
      }
    }
    const location = await prisma.warehouseLocation.update({
      where: { id },
      data: {
        ...(nextCode !== existing.code ? { code: nextCode } : {}),
        ...(body.rack !== undefined ? { rack } : {}),
        ...(body.shelf !== undefined ? { shelf } : {}),
        ...(body.bin !== undefined ? { bin } : {}),
        ...(body.description !== undefined ? { description: body.description?.trim() || null } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      },
      include: { warehouse: { select: { id: true, code: true, name: true } }, _count: { select: { variants: true } } },
    });
    dropCache(CACHE_TAGS.locations);
    await auditSafe({
      userId: user.id, action: 'LOCATION_UPDATED', entityType: 'WAREHOUSE_LOCATION', entityId: location.id, ipAddress: clientIp(request),
      details: { fields: Object.keys(body), code: location.code, rack, shelf, bin },
    });
    return NextResponse.json(serialize({ location }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'variants.write' });
    const { id } = await params;
    const existing = await prisma.warehouseLocation.findUnique({
      where: { id },
      include: { _count: { select: { variants: true, balances: true } } },
    });
    if (!existing) throw new ApiError(404, 'Location not found.', 'LOCATION_NOT_FOUND');
    if (existing._count.variants > 0 || existing._count.balances > 0) {
      throw new ApiError(409, 'SKUs are assigned to this location. Move them to another location first, or mark this location inactive.', 'LOCATION_IN_USE');
    }
    await prisma.warehouseLocation.delete({ where: { id } });
    dropCache(CACHE_TAGS.locations);
    await auditSafe({
      userId: user.id, action: 'LOCATION_DELETED', entityType: 'WAREHOUSE_LOCATION', entityId: id, ipAddress: clientIp(request),
      details: { code: existing.code },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
