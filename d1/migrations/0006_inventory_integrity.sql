-- Inventory integrity guards.
-- InventoryMovement is the stock ledger. Rows must never be edited or deleted by the application.
-- The verified restore path removes these triggers inside its own transaction and adds them again.
CREATE TRIGGER IF NOT EXISTS "InventoryMovement_no_update"
BEFORE UPDATE ON "InventoryMovement"
BEGIN
  SELECT RAISE(ABORT, 'InventoryMovement is append-only and cannot be updated');
END;

CREATE TRIGGER IF NOT EXISTS "InventoryMovement_no_delete"
BEFORE DELETE ON "InventoryMovement"
BEGIN
  SELECT RAISE(ABORT, 'InventoryMovement is append-only and cannot be deleted');
END;
