-- L4 local/test receipt metadata only. No historical instructions are guessed.
ALTER TABLE payment_attempts ADD COLUMN manual_instructions_snapshot jsonb;
ALTER TABLE payment_attempts ADD CONSTRAINT payment_attempts_manual_instructions_method
CHECK (manual_instructions_snapshot IS NULL OR
  (method = 'instapay' AND jsonb_typeof(manual_instructions_snapshot) = 'object'));

CREATE FUNCTION rf_guard_manual_instructions_snapshot()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.manual_instructions_snapshot IS NOT NULL
    AND NEW.manual_instructions_snapshot IS DISTINCT FROM OLD.manual_instructions_snapshot THEN
    RAISE EXCEPTION 'manual instructions snapshot is immutable' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.manual_instructions_snapshot IS NULL AND NEW.manual_instructions_snapshot IS NOT NULL
    AND (OLD.capability_version <> 0 OR NEW.capability_version <> 1
      OR OLD.capability_expires_at IS NOT NULL OR NEW.capability_expires_at IS NULL
      OR OLD.capability_consumed_at IS NOT NULL OR NEW.capability_consumed_at IS NOT NULL
      OR OLD.state <> 'awaiting_proof' OR NEW.state <> 'awaiting_proof') THEN
    RAISE EXCEPTION 'manual instructions require initial claims' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payment_attempts_manual_instructions_guard
BEFORE UPDATE ON payment_attempts
FOR EACH ROW EXECUTE FUNCTION rf_guard_manual_instructions_snapshot();
