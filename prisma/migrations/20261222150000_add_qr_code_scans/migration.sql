-- CreateTable
CREATE TABLE "QrCodeScan" (
    "id" TEXT NOT NULL,
    "qrCodeId" TEXT NOT NULL,
    "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userAgent" TEXT,
    "referer" TEXT,
    "ipHash" TEXT,

    CONSTRAINT "QrCodeScan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QrCodeScan_qrCodeId_idx" ON "QrCodeScan"("qrCodeId");

-- CreateIndex
CREATE INDEX "QrCodeScan_scannedAt_idx" ON "QrCodeScan"("scannedAt");

-- AddForeignKey
ALTER TABLE "QrCodeScan" ADD CONSTRAINT "QrCodeScan_qrCodeId_fkey" FOREIGN KEY ("qrCodeId") REFERENCES "QrCode"("id") ON DELETE CASCADE ON UPDATE CASCADE;
