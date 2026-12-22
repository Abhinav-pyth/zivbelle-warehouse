-- Create ScanIdempotency table for offline scan replay protection.
CREATE TABLE "ScanIdempotency" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScanIdempotency_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ScanIdempotency_scope_createdAt_idx" ON "ScanIdempotency"("scope", "createdAt");
