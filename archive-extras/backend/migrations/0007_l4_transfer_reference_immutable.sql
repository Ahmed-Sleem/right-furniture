-- L4 internal transfer-code binding. Historical codes and NULLs are not backfilled.
-- Codes are assigned on attempt INSERT only; never reassigned, cleared, or added
-- later by an UPDATE. Attempt/order identity cannot move the binding either.
-- Existing capability/state/review updates remain legal.
CREATE FUNCTION rf_reject_transfer_reference_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.manual_reference IS DISTINCT FROM OLD.manual_reference
    OR NEW.order_id IS DISTINCT FROM OLD.order_id
    OR NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'transfer reference is immutable' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payment_attempts_transfer_reference_immutable
BEFORE UPDATE ON payment_attempts
FOR EACH ROW EXECUTE FUNCTION rf_reject_transfer_reference_mutation();
