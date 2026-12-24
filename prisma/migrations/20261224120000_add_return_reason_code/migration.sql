-- Add structured return reason code and an optional note. Old returns keep a NULL code (not classified).
ALTER TABLE "Return" ADD COLUMN "reasonCode" TEXT,
ADD COLUMN "reasonNote" TEXT;

CREATE INDEX "Return_reasonCode_idx" ON "Return"("reasonCode");
