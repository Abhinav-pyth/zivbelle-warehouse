-- Performance indexes for common filters and list queries.
CREATE INDEX IF NOT EXISTS "Order_status_createdAt_idx" ON "Order"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "Order_paymentStatus_createdAt_idx" ON "Order"("paymentStatus", "createdAt");
CREATE INDEX IF NOT EXISTS "Product_categoryId_isActive_deletedAt_idx" ON "Product"("categoryId", "isActive", "deletedAt");
CREATE INDEX IF NOT EXISTS "ProductVariant_productId_isActive_deletedAt_idx" ON "ProductVariant"("productId", "isActive", "deletedAt");
CREATE INDEX IF NOT EXISTS "StockCount_status_createdAt_idx" ON "StockCount"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_entityType_createdAt_idx" ON "AuditLog"("entityType", "createdAt");
