-- Track how FileAsset bytes are stored.
-- Existing rows stay uncompressed ("raw"). New rows are gzip-compressed ("gzip").
ALTER TABLE "FileAsset" ADD COLUMN "encoding" TEXT NOT NULL DEFAULT 'raw';
