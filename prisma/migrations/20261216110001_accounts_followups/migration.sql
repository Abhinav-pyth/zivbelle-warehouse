-- COD settlements: money collected by a courier, then paid to the bank
CREATE TABLE "CodSettlement" (
    "id" TEXT NOT NULL,
    "courier" TEXT NOT NULL,
    "awbNumber" TEXT,
    "orderNumber" TEXT,
    "collectedAmount" DECIMAL(12,2) NOT NULL,
    "settledAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "collectedOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledOn" TIMESTAMP(3),
    "bankAccountId" TEXT,
    "transactionId" TEXT,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CodSettlement_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CodSettlement_courier_idx" ON "CodSettlement"("courier");
CREATE INDEX "CodSettlement_bankAccountId_idx" ON "CodSettlement"("bankAccountId");
CREATE INDEX "CodSettlement_collectedOn_idx" ON "CodSettlement"("collectedOn");

-- Monthly recurring expenses
CREATE TABLE "RecurringExpense" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "bankAccountId" TEXT,
    "paidBy" TEXT,
    "dayOfMonth" INTEGER NOT NULL,
    "nextRunOn" TIMESTAMP(3) NOT NULL,
    "lastRunOn" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringExpense_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RecurringExpense_isActive_nextRunOn_idx" ON "RecurringExpense"("isActive", "nextRunOn");

-- Accountant role and its permissions
INSERT INTO "Role" ("id", "code", "name", "description", "createdAt")
VALUES ('role_accountant', 'ACCOUNTANT', 'Accountant', 'Accountant role', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "Role" r, "Permission" p
WHERE r."code" = 'ACCOUNTANT'
  AND p."code" IN ('reports.read', 'reports.financial', 'orders.read', 'returns.read', 'suppliers.read')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
