-- Native D1 translation of PostgreSQL 0008 manual instruction metadata.
-- No recipient, bank, QR, or operational instruction value is invented.

ALTER TABLE payment_attempts ADD COLUMN manual_instructions_snapshot TEXT
  CHECK (manual_instructions_snapshot IS NULL OR (
    method = 'instapay' AND json_valid(manual_instructions_snapshot) AND json_type(manual_instructions_snapshot) = 'object'
  ));

CREATE TRIGGER payment_attempts_manual_instructions_guard
BEFORE UPDATE ON payment_attempts FOR EACH ROW
WHEN (
  (OLD.manual_instructions_snapshot IS NOT NULL AND NEW.manual_instructions_snapshot IS NOT OLD.manual_instructions_snapshot)
  OR (
    OLD.manual_instructions_snapshot IS NULL AND NEW.manual_instructions_snapshot IS NOT NULL AND NOT (
      OLD.capability_version = 0 AND NEW.capability_version = 1
      AND OLD.capability_expires_at IS NULL AND NEW.capability_expires_at IS NOT NULL
      AND OLD.capability_consumed_at IS NULL AND NEW.capability_consumed_at IS NULL
      AND OLD.state = 'awaiting_proof' AND NEW.state = 'awaiting_proof'
    )
  )
)
BEGIN
  SELECT RAISE(ABORT, 'manual instructions snapshot guard failed');
END;
