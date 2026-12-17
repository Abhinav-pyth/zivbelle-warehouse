-- Sales money linked to orders: order income, courier fee and refund.
CREATE TABLE "OrderMoney" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "bankAccountId" TEXT,
    "transactionId" TEXT,
    "occurredOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderMoney_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderMoney_orderId_idx" ON "OrderMoney"("orderId");
CREATE INDEX "OrderMoney_kind_idx" ON "OrderMoney"("kind");
CREATE INDEX "OrderMoney_bankAccountId_idx" ON "OrderMoney"("bankAccountId");
CREATE INDEX "OrderMoney_occurredOn_idx" ON "OrderMoney"("occurredOn");
CREATE INDEX "OrderMoney_transactionId_idx" ON "OrderMoney"("transactionId");

-- AddForeignKey
ALTER TABLE "OrderMoney" ADD CONSTRAINT "OrderMoney_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderMoney" ADD CONSTRAINT "OrderMoney_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OrderMoney" ADD CONSTRAINT "OrderMoney_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
