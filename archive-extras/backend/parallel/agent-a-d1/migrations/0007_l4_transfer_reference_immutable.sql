-- Native D1 translation of PostgreSQL 0007 immutable transfer binding.

CREATE TRIGGER payment_attempts_transfer_reference_immutable
BEFORE UPDATE ON payment_attempts FOR EACH ROW
WHEN NEW.manual_reference IS NOT OLD.manual_reference
  OR NEW.order_id IS NOT OLD.order_id OR NEW.id IS NOT OLD.id
BEGIN
  SELECT RAISE(ABORT, 'transfer reference is immutable');
END;

CREATE TRIGGER payment_attempts_identity_immutable
BEFORE UPDATE ON payment_attempts FOR EACH ROW
WHEN NEW.id IS NOT OLD.id OR NEW.order_id IS NOT OLD.order_id
  OR NEW.method IS NOT OLD.method OR NEW.amount_piastres IS NOT OLD.amount_piastres
  OR NEW.currency IS NOT OLD.currency OR NEW.merchant_reference IS NOT OLD.merchant_reference
BEGIN
  SELECT RAISE(ABORT, 'payment attempt identity is immutable');
END;
