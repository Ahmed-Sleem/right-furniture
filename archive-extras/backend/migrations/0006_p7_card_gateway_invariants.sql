-- P7 local/synthetic card gateway recovery transition extension. No provider connection is configured here.

-- One immutable order payment method has exactly one local payment attempt. This
-- closes concurrent hosted-create races before an injected provider can run.
CREATE UNIQUE INDEX payment_attempts_one_attempt_per_order
  ON payment_attempts (order_id);

CREATE OR REPLACE FUNCTION rf_validate_payment_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.method IS DISTINCT FROM OLD.method THEN
    RAISE EXCEPTION 'payment method is immutable' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.state = OLD.state THEN
    RETURN NEW;
  END IF;

  IF (OLD.method = 'cod' AND OLD.state = 'pay_on_delivery' AND NEW.state = 'paid')
    OR (OLD.method = 'instapay' AND OLD.state = 'awaiting_proof' AND NEW.state = 'proof_reserved')
    OR (OLD.method = 'instapay' AND OLD.state = 'proof_reserved' AND NEW.state IN ('awaiting_proof', 'awaiting_manual_check'))
    OR (OLD.method = 'instapay' AND OLD.state = 'awaiting_manual_check' AND NEW.state IN ('paid', 'rejected'))
    OR (OLD.method = 'card' AND OLD.state = 'gateway_initializing' AND NEW.state IN ('awaiting_gateway', 'gateway_unknown', 'failed'))
    OR (OLD.method = 'card' AND OLD.state = 'gateway_unknown' AND NEW.state IN ('awaiting_gateway', 'failed'))
    OR (OLD.method = 'card' AND OLD.state = 'awaiting_gateway' AND NEW.state IN ('paid', 'failed', 'expired', 'voided'))
    OR (OLD.method = 'card' AND OLD.state = 'paid' AND NEW.state = 'refunded') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'illegal payment transition: % -> %', OLD.state, NEW.state USING ERRCODE = 'P0001';
END;
$$;
