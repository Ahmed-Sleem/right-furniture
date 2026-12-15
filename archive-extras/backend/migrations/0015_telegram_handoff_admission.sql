-- A database-global safety ceiling, NOT a substitute for edge/per-client admission or a Free-capacity claim.
-- Policy lives here once: 120 creation attempts per anchored hour, 1000 retained challenges, 100 expired rows per sweep.
CREATE TABLE telegram_handoff_admission (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  window_ends_at timestamptz NOT NULL,
  creations integer NOT NULL CHECK (creations BETWEEN 0 AND 120)
);
-- Existing recent challenges consume the initial window too; old over-cap tables fail closed until safely pruned.
INSERT INTO telegram_handoff_admission (singleton, window_ends_at, creations)
SELECT true, statement_timestamp() + interval '1 hour', count(*)::integer FROM (
  SELECT 1 FROM telegram_recovery_handoffs WHERE created_at > statement_timestamp() - interval '1 hour' LIMIT 120
) recent;
CREATE INDEX telegram_handoff_expiry_idx ON telegram_recovery_handoffs (expires_at, support_code);

-- Only expired challenge metadata may be removed. Recovery/event/audit/order history is never touched.
CREATE OR REPLACE FUNCTION rf_telegram_handoff_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.expires_at > statement_timestamp() THEN
      RAISE EXCEPTION 'live handoff history is immutable' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.recovery_id IS NOT NULL OR NEW.next_poll_at <> NEW.created_at THEN
      RAISE EXCEPTION 'handoff must start pending' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.support_code IS DISTINCT FROM OLD.support_code OR NEW.secret_sha256 IS DISTINCT FROM OLD.secret_sha256
    OR NEW.order_reference IS DISTINCT FROM OLD.order_reference OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.expires_at IS DISTINCT FROM OLD.expires_at OR NEW.next_poll_at < OLD.next_poll_at
    OR (OLD.recovery_id IS NOT NULL AND NEW.recovery_id IS DISTINCT FROM OLD.recovery_id) THEN
    RAISE EXCEPTION 'handoff history is immutable' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.recovery_id IS DISTINCT FROM OLD.recovery_id AND NOT EXISTS (
    SELECT 1 FROM telegram_receipt_recoveries r JOIN payment_attempts a ON a.id = r.payment_attempt_id
      JOIN orders o ON o.id = a.order_id WHERE r.id = NEW.recovery_id AND o.public_reference = NEW.order_reference
      AND r.created_at >= NEW.created_at AND r.created_at < NEW.expires_at
      AND a.receipt_delivery_mode = 'telegram' AND a.capability_version = r.next_version
      AND a.capability_consumed_at IS NULL AND a.capability_expires_at = r.expires_at
      AND a.state = 'awaiting_proof' AND o.payment_state = 'awaiting_proof'
  ) THEN RAISE EXCEPTION 'invalid handoff recovery binding' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END;
$$;

-- No caller-supplied time/limit/identity. Fixed search_path and qualified relations prevent definer-name hijacking.
CREATE FUNCTION rf_prune_telegram_handoffs() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE removed integer;
BEGIN
  PERFORM 1 FROM public.telegram_handoff_admission WHERE singleton FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'handoff admission unavailable' USING ERRCODE = 'RFH01'; END IF;
  WITH expired AS (
    SELECT support_code FROM public.telegram_recovery_handoffs WHERE expires_at <= statement_timestamp()
    ORDER BY expires_at, support_code LIMIT 100 FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.telegram_recovery_handoffs h USING expired e WHERE h.support_code = e.support_code;
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END;
$$;

CREATE FUNCTION rf_admit_telegram_handoff() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE budget public.telegram_handoff_admission%ROWTYPE; at_time timestamptz;
BEGIN
  -- Pruning acquires the singleton lock BEFORE challenge locks; all inserters share it through commit.
  PERFORM public.rf_prune_telegram_handoffs();
  SELECT * INTO STRICT budget FROM public.telegram_handoff_admission WHERE singleton FOR UPDATE;
  at_time := clock_timestamp();
  IF budget.window_ends_at <= at_time THEN
    budget.creations := 0;
    budget.window_ends_at := at_time + interval '1 hour';
  END IF;
  IF budget.creations >= 120 OR (SELECT count(*) FROM (SELECT 1 FROM public.telegram_recovery_handoffs LIMIT 1000) retained) >= 1000 THEN
    RAISE EXCEPTION 'handoff admission unavailable' USING ERRCODE = 'RFH01';
  END IF;
  UPDATE public.telegram_handoff_admission SET creations = budget.creations + 1, window_ends_at = budget.window_ends_at WHERE singleton;
  RETURN NEW;
END;
$$;
CREATE TRIGGER telegram_handoff_admission BEFORE INSERT ON telegram_recovery_handoffs
FOR EACH ROW EXECUTE FUNCTION rf_admit_telegram_handoff();
REVOKE ALL ON telegram_handoff_admission FROM PUBLIC, rf_app;
GRANT ALL ON telegram_handoff_admission TO rf_migrator;
REVOKE ALL ON FUNCTION rf_admit_telegram_handoff(), rf_prune_telegram_handoffs() FROM PUBLIC, rf_app;
GRANT EXECUTE ON FUNCTION rf_prune_telegram_handoffs() TO rf_app;
-- rf_app retains INSERT but cannot bypass its trigger, change the budget, or issue DELETE/TRUNCATE.
