-- AlterTable
ALTER TABLE "Expense" ADD COLUMN "manufacturerId" TEXT;

-- CreateIndex
CREATE INDEX "Expense_manufacturerId_idx" ON "Expense"("manufacturerId");

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
