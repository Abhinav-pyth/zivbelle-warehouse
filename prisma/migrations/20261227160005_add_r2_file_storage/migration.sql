-- AlterTable
ALTER TABLE "FileAsset" ADD COLUMN     "r2Key" TEXT,
ADD COLUMN     "storage" TEXT NOT NULL DEFAULT 'db',
ALTER COLUMN "data" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "FileAsset_storage_idx" ON "FileAsset"("storage");
