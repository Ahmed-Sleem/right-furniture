-- Durable retry admission only; no payment authority, proof replacement or metadata rewrite.
ALTER TABLE proof_objects ADD COLUMN reconciliation_after timestamptz;
CREATE INDEX proof_objects_reconciliation_due_idx
  ON proof_objects ((COALESCE(reconciliation_after, created_at)), id) WHERE state = 'reserved';

CREATE OR REPLACE FUNCTION rf_validate_proof_object_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.payment_attempt_id IS DISTINCT FROM OLD.payment_attempt_id
    OR NEW.object_key IS DISTINCT FROM OLD.object_key
    OR NEW.media_type IS DISTINCT FROM OLD.media_type
    OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
    OR NEW.width IS DISTINCT FROM OLD.width
    OR NEW.height IS DISTINCT FROM OLD.height
    OR NEW.checksum_sha256 IS DISTINCT FROM OLD.checksum_sha256
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'proof object metadata is immutable' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.reconciliation_after IS DISTINCT FROM OLD.reconciliation_after THEN
    IF OLD.state = 'reserved' AND NEW.state = 'reserved'
      AND NEW.accepted_at IS NOT DISTINCT FROM OLD.accepted_at
      AND NEW.reconciliation_after IS NOT NULL
      AND (OLD.reconciliation_after IS NULL OR NEW.reconciliation_after > OLD.reconciliation_after) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'illegal proof reconciliation admission' USING ERRCODE = 'P0001';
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
