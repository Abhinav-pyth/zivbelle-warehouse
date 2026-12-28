-- Add quality-hold stock tracking to InventoryBalance
ALTER TABLE "InventoryBalance" ADD COLUMN "qualityHold" INTEGER NOT NULL DEFAULT 0;

-- Add reversal reference to InventoryMovement for audit trail
ALTER TABLE "InventoryMovement" ADD COLUMN "reversalOfId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "InventoryMovement_reversalOfId_key" ON "InventoryMovement"("reversalOfId");
