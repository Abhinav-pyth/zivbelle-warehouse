-- CreateEnum
CREATE TYPE "QrCodeType" AS ENUM ('INSTAGRAM', 'FACEBOOK', 'YOUTUBE', 'WHATSAPP', 'WEBSITE', 'GOOGLE_MAPS', 'VCARD', 'CUSTOM');

-- CreateTable
CREATE TABLE "QrCode" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" "QrCodeType" NOT NULL,
    "category" TEXT,
    "payload" TEXT NOT NULL,
    "description" TEXT,
    "foregroundColor" TEXT NOT NULL DEFAULT '#000000',
    "backgroundColor" TEXT NOT NULL DEFAULT '#FFFFFF',
    "errorCorrectionLevel" TEXT NOT NULL DEFAULT 'M',
    "size" INTEGER NOT NULL DEFAULT 512,
    "logoEnabled" BOOLEAN NOT NULL DEFAULT false,
    "logoUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isTracked" BOOLEAN NOT NULL DEFAULT false,
    "trackingCode" TEXT,
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QrCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "QrCode_trackingCode_key" ON "QrCode"("trackingCode");

-- CreateIndex
CREATE INDEX "QrCode_type_idx" ON "QrCode"("type");

-- CreateIndex
CREATE INDEX "QrCode_isActive_idx" ON "QrCode"("isActive");

-- CreateIndex
CREATE INDEX "QrCode_createdAt_idx" ON "QrCode"("createdAt");

-- CreateIndex
CREATE INDEX "QrCode_createdById_idx" ON "QrCode"("createdById");

-- AddForeignKey
ALTER TABLE "QrCode" ADD CONSTRAINT "QrCode_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
