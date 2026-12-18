-- Native D1 translation of PostgreSQL 0005 proof metadata/transition invariants.
-- Reconciliation admission is added by 0010, not guessed here.

CREATE TRIGGER proof_objects_transition_legal
BEFORE UPDATE ON proof_objects FOR EACH ROW
WHEN (
  NEW.id IS NOT OLD.id OR NEW.payment_attempt_id IS NOT OLD.payment_attempt_id
  OR NEW.object_key IS NOT OLD.object_key OR NEW.media_type IS NOT OLD.media_type
  OR NEW.byte_size IS NOT OLD.byte_size OR NEW.width IS NOT OLD.width
  OR NEW.height IS NOT OLD.height OR NEW.checksum_sha256 IS NOT OLD.checksum_sha256
  OR NEW.created_at IS NOT OLD.created_at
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
