-- CreateTable
CREATE TABLE "ImportantContact" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'OTHER',
    "role" TEXT,
    "company" TEXT,
    "phone" TEXT NOT NULL,
    "altPhone" TEXT,
    "email" TEXT,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportantContact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ImportantContact_category_idx" ON "ImportantContact"("category");

-- CreateIndex
CREATE INDEX "ImportantContact_name_idx" ON "ImportantContact"("name");
