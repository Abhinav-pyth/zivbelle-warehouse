-- Add rack, shelf and bin parts to warehouse locations.
ALTER TABLE "WarehouseLocation" ADD COLUMN "rack" TEXT,
ADD COLUMN "shelf" TEXT,
ADD COLUMN "bin" TEXT;
