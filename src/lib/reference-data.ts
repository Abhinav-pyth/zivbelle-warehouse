import { prisma } from './db';
import { CACHE_TAGS, cachedRead } from './server-cache';

/** Master lists used by forms and filters. They change rarely, so they are cached across requests. */

export const getCategories = cachedRead(
  'categories',
  [CACHE_TAGS.categories],
  () => prisma.category.findMany({ orderBy: { name: 'asc' } }),
  600,
);

export const getColours = cachedRead(
  'colours',
  [CACHE_TAGS.colours],
  () => prisma.colour.findMany({ orderBy: { name: 'asc' } }),
  600,
);

export const getSizes = cachedRead(
  'sizes',
  [CACHE_TAGS.sizes],
  () => prisma.size.findMany({ orderBy: { sortOrder: 'asc' } }),
  600,
);

export const getLocations = cachedRead(
  'locations',
  [CACHE_TAGS.locations],
  () => prisma.warehouseLocation.findMany({
    where: { isActive: true },
    include: { warehouse: { select: { code: true, name: true } } },
    orderBy: { code: 'asc' },
  }),
  600,
);

export const getSuppliers = cachedRead(
  'suppliers',
  [CACHE_TAGS.suppliers],
  () => prisma.supplier.findMany({
    where: { deletedAt: null, isActive: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, contactPerson: true, phone: true, email: true, gstin: true },
  }),
  300,
);

export const getManufacturers = cachedRead(
  'manufacturers',
  [CACHE_TAGS.manufacturers],
  () => prisma.manufacturer.findMany({
    where: { deletedAt: null },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, contactPerson: true, phone: true, email: true },
  }),
  300,
);

export const getSalesChannels = cachedRead(
  'sales-channels',
  [CACHE_TAGS.channels],
  () => prisma.salesChannel.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' },
    select: { id: true, code: true, name: true, requiresExternalId: true },
  }),
  600,
);

export const getWarehouses = cachedRead(
  'warehouses',
  [CACHE_TAGS.warehouses],
  () => prisma.warehouse.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
  600,
);
