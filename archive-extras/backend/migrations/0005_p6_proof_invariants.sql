-- P6 local/synthetic proof transition guards. No storage/provider is configured here.

ALTER TABLE proof_objects
  ADD CONSTRAINT proof_objects_accepted_timestamp_check
  CHECK ((state = 'accepted') = (accepted_at IS NOT NULL));

CREATE OR REPLACE FUNCTION rf_validate_proof_object_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.payment_attempt_id IS DISTINCT FROM OLD.payment_attempt_id
    OR NEW.object_key IS DISTINCT FROM OLD.object_key
    OR NEW.media_type IS DISTINCT FROM OLD.media_type
    OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
    OR NEW.width IS DISTINCT FROM OLD.width
    OR NEW.height IS DISTINCT FROM OLD.height
    OR NEW.checksum_sha256 IS DISTINCT FROM OLD.checksum_sha256
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'proof object metadata is immutable' USING ERRCODE = 'P0001';
  END IF;

  IF OLD.state = 'reserved' AND NEW.state = 'accepted' AND NEW.accepted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF OLD.state = 'reserved' AND NEW.state = 'abandoned' AND NEW.accepted_at IS NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'illegal proof object transition: % -> %', OLD.state, NEW.state USING ERRCODE = 'P0001';
END;
$$;

CREATE TRIGGER proof_objects_transition_legal
BEFORE UPDATE ON proof_objects
FOR EACH ROW EXECUTE FUNCTION rf_validate_proof_object_transition();
