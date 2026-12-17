-- Bank account opening balance
ALTER TABLE "BankAccount" ADD COLUMN "openingBalance" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- Partner ledger kind and bank link
ALTER TABLE "Investment" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'INVESTMENT',
ADD COLUMN "bankAccountId" TEXT;

-- Expense bank link, stock purchase link and receipt file
ALTER TABLE "Expense" ADD COLUMN "bankAccountId" TEXT,
ADD COLUMN "purchaseId" TEXT,
ADD COLUMN "receiptUrl" TEXT,
ADD COLUMN "receiptName" TEXT;

-- CreateTable
CREATE TABLE "BankTransfer" (
    "id" TEXT NOT NULL,
    "fromBankAccountId" TEXT NOT NULL,
    "toBankAccountId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "transferredOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transactionId" TEXT,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Investment_kind_idx" ON "Investment"("kind");
CREATE INDEX "Investment_bankAccountId_idx" ON "Investment"("bankAccountId");
CREATE INDEX "Expense_bankAccountId_idx" ON "Expense"("bankAccountId");
CREATE UNIQUE INDEX "Expense_purchaseId_key" ON "Expense"("purchaseId");
CREATE INDEX "BankTransfer_fromBankAccountId_idx" ON "BankTransfer"("fromBankAccountId");
CREATE INDEX "BankTransfer_toBankAccountId_idx" ON "BankTransfer"("toBankAccountId");
CREATE INDEX "BankTransfer_transferredOn_idx" ON "BankTransfer"("transferredOn");

-- AddForeignKey
ALTER TABLE "Investment" ADD CONSTRAINT "Investment_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BankTransfer" ADD CONSTRAINT "BankTransfer_fromBankAccountId_fkey" FOREIGN KEY ("fromBankAccountId") REFERENCES "BankAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BankTransfer" ADD CONSTRAINT "BankTransfer_toBankAccountId_fkey" FOREIGN KEY ("toBankAccountId") REFERENCES "BankAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BankTransfer" ADD CONSTRAINT "BankTransfer_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
