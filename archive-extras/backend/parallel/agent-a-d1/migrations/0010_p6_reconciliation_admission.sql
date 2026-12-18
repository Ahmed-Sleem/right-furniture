-- Native D1 translation of PostgreSQL 0010 durable proof retry admission.
-- This is a metadata lease only; it performs no object I/O or payment transition.

ALTER TABLE proof_objects ADD COLUMN reconciliation_after INTEGER
  CHECK (reconciliation_after IS NULL OR reconciliation_after BETWEEN 0 AND 9007199254740991);

CREATE INDEX proof_objects_reconciliation_due_idx
  ON proof_objects(COALESCE(reconciliation_after, created_at), id) WHERE state = 'reserved';

DROP TRIGGER proof_objects_transition_legal;

CREATE TRIGGER proof_objects_transition_legal
BEFORE UPDATE ON proof_objects FOR EACH ROW
WHEN (
  NEW.id IS NOT OLD.id OR NEW.payment_attempt_id IS NOT OLD.payment_attempt_id
  OR NEW.object_key IS NOT OLD.object_key OR NEW.media_type IS NOT OLD.media_type
  OR NEW.byte_size IS NOT OLD.byte_size OR NEW.width IS NOT OLD.width
  OR NEW.height IS NOT OLD.height OR NEW.checksum_sha256 IS NOT OLD.checksum_sha256
  OR NEW.created_at IS NOT OLD.created_at
) OR (
  NEW.reconciliation_after IS NOT OLD.reconciliation_after AND NOT (
    OLD.state = 'reserved' AND NEW.state = 'reserved'
    AND NEW.accepted_at IS OLD.accepted_at
    AND NEW.reconciliation_after IS NOT NULL
    AND (OLD.reconciliation_after IS NULL OR NEW.reconciliation_after > OLD.reconciliation_after)
  )
) OR (
  NEW.state IS NOT OLD.state AND NOT (
    (OLD.state = 'reserved' AND NEW.state = 'accepted' AND NEW.accepted_at IS NOT NULL)
    OR (OLD.state = 'reserved' AND NEW.state = 'abandoned' AND NEW.accepted_at IS NULL)
  )
) OR (
  NEW.state IS OLD.state AND NEW.accepted_at IS NOT OLD.accepted_at
)
BEGIN
  SELECT RAISE(ABORT, 'illegal proof object transition');
END;
