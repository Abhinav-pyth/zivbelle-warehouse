-- Move company document files from D1 to Cloudflare R2.
-- Metadata stays in "CompanyDocument". "data" becomes nullable and is only kept
-- for legacy rows with storage = 'db' until they are moved by the migration script.
-- "storage" is 'r2' for R2 rows, and "r2Key" is the object key in the bucket.

CREATE TABLE "new_CompanyDocument" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'OTHER',
    "description" TEXT,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "data" BLOB,
    "storage" TEXT NOT NULL DEFAULT 'db',
    "r2Key" TEXT,
    "uploadedById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CompanyDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

INSERT INTO "new_CompanyDocument" (
    "id", "title", "category", "description", "fileName", "mimeType", "sizeBytes",
    "data", "storage", "r2Key", "uploadedById", "createdAt", "updatedAt"
)
SELECT
    "id", "title", "category", "description", "fileName", "mimeType", "sizeBytes",
    "data", 'db', NULL, "uploadedById", "createdAt", "updatedAt"
FROM "CompanyDocument";

DROP TABLE "CompanyDocument";
ALTER TABLE "new_CompanyDocument" RENAME TO "CompanyDocument";

CREATE INDEX "CompanyDocument_category_idx" ON "CompanyDocument"("category");
CREATE INDEX "CompanyDocument_createdAt_idx" ON "CompanyDocument"("createdAt");
CREATE INDEX "CompanyDocument_storage_idx" ON "CompanyDocument"("storage");
