-- AlterEnum
ALTER TYPE "MovementType" ADD VALUE IF NOT EXISTS 'TRANSFER';

-- AlterTable
ALTER TABLE "InventoryMovement" ADD COLUMN "fromLocationId" TEXT;
ALTER TABLE "InventoryMovement" ADD COLUMN "toLocationId" TEXT;

-- AddForeignKey
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_fromLocationId_fkey" FOREIGN KEY ("fromLocationId") REFERENCES "WarehouseLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_toLocationId_fkey" FOREIGN KEY ("toLocationId") REFERENCES "WarehouseLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;