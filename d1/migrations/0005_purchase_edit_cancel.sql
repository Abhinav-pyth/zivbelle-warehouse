-- Purchase edit and cancel: keep the record for history and mark it cancelled.
ALTER TABLE "Purchase" ADD COLUMN "cancelledAt" DATETIME;
ALTER TABLE "Purchase" ADD COLUMN "cancelledById" TEXT;
ALTER TABLE "Purchase" ADD COLUMN "cancelReason" TEXT;

-- Link automatic extra cost expenses to their purchase (one purchase can have many).
ALTER TABLE "Expense" ADD COLUMN "extraPurchaseId" TEXT REFERENCES "Purchase" ("id") ON DELETE SET NULL;

CREATE INDEX "Purchase_cancelledAt_idx" ON "Purchase"("cancelledAt");
CREATE INDEX "Expense_extraPurchaseId_idx" ON "Expense"("extraPurchaseId");

-- Backfill the link for extra cost expenses created before this column existed.
UPDATE "Expense"
SET "extraPurchaseId" = (
  SELECT p."id" FROM "Purchase" p
  WHERE "Expense"."notes" LIKE 'Extra cost from purchase ' || p."purchaseNumber" || '%'
)
WHERE "purchaseId" IS NULL
  AND "extraPurchaseId" IS NULL
  AND "notes" LIKE 'Extra cost from purchase %';
