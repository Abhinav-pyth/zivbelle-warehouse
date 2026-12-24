import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson, clientIp } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';
import { buildLocationCode } from '@/lib/location';
import { CACHE_TAGS, dropCache } from '@/lib/server-cache';

const createSchema = z.object({
  warehouseId: z.string().min(1),
  rack: z.string().trim().min(1, 'Enter the rack.').max(30),
  shelf: z.string().trim().min(1, 'Enter the shelf.').max(30),
  bin: z.string().trim().min(1, 'Enter the bin.').max(30),
  description: z.string().trim().max(200).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'inventory.read' });
    const locations = await prisma.warehouseLocation.findMany({
      include: { warehouse: { select: { id: true, code: true, name: true } }, _count: { select: { variants: true } } },
      orderBy: [{ warehouse: { code: 'asc' } }, { code: 'asc' }],
    });
    return NextResponse.json(serialize({ items: locations }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'variants.write' });
    const body = createSchema.parse(await readJson(request));
    const warehouse = await prisma.warehouse.findUnique({ where: { id: body.warehouseId } });
    if (!warehouse || !warehouse.isActive) throw new ApiError(422, 'Select a valid warehouse.', 'INVALID_WAREHOUSE');
    const rack = body.rack.trim();
    const shelf = body.shelf.trim();
    const bin = body.bin.trim();
    const code = buildLocationCode(rack, shelf, bin);
    const duplicate = await prisma.warehouseLocation.findUnique({
      where: { warehouseId_code: { warehouseId: warehouse.id, code } },
    });
    if (duplicate) throw new ApiError(409, `Location ${code} already exists in ${warehouse.name}.`, 'DUPLICATE_LOCATION');
    const location = await prisma.warehouseLocation.create({
      data: {
        warehouseId: warehouse.id,
        code,
        rack,
        shelf,
        bin,
        description: body.description?.trim() || null,
        isActive: body.isActive ?? true,
      },
      include: { warehouse: { select: { id: true, code: true, name: true } }, _count: { select: { variants: true } } },
    });
    dropCache(CACHE_TAGS.locations);
    await auditSafe({
      userId: user.id, action: 'LOCATION_CREATED', entityType: 'WAREHOUSE_LOCATION', entityId: location.id, ipAddress: clientIp(request),
      details: { warehouse: warehouse.code, code, rack, shelf, bin },
    });
    return NextResponse.json(serialize({ location }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
