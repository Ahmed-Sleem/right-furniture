-- P2 invariant triggers. Application code complements these database-enforced rules.

CREATE OR REPLACE FUNCTION rf_reject_append_only_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'P0001';
END;
$$;

CREATE OR REPLACE FUNCTION rf_reject_order_snapshot_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.public_reference IS DISTINCT FROM OLD.public_reference
    OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
    OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
    OR NEW.catalog_version IS DISTINCT FROM OLD.catalog_version
    OR NEW.subtotal_piastres IS DISTINCT FROM OLD.subtotal_piastres
    OR NEW.delivery_fee_piastres IS DISTINCT FROM OLD.delivery_fee_piastres
    OR NEW.total_piastres IS DISTINCT FROM OLD.total_piastres
    OR NEW.contact_snapshot IS DISTINCT FROM OLD.contact_snapshot
    OR NEW.delivery_snapshot IS DISTINCT FROM OLD.delivery_snapshot THEN
    RAISE EXCEPTION 'order snapshots are immutable' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION rf_validate_order_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  IF (OLD.status = 'new' AND NEW.status IN ('contacted', 'cancelled'))
    OR (OLD.status = 'contacted' AND NEW.status IN ('confirmed', 'cancelled'))
    OR (OLD.status = 'confirmed' AND NEW.status IN ('completed', 'cancelled')) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'illegal order transition: % -> %', OLD.status, NEW.status USING ERRCODE = 'P0001';
END;
$$;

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

CREATE OR REPLACE FUNCTION rf_reject_accepted_proof_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.state = 'accepted' THEN
    RAISE EXCEPTION 'accepted proof is immutable' USING ERRCODE = 'P0001';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE OR REPLACE FUNCTION rf_reject_consultation_snapshot_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.public_reference IS DISTINCT FROM OLD.public_reference
    OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
    OR NEW.source IS DISTINCT FROM OLD.source
    OR NEW.product_context IS DISTINCT FROM OLD.product_context
    OR NEW.submitted_contact_snapshot IS DISTINCT FROM OLD.submitted_contact_snapshot THEN
    RAISE EXCEPTION 'consultation snapshot is immutable' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION rf_require_appointment_for_booking()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.lifecycle = 'booked' AND OLD.lifecycle IS DISTINCT FROM 'booked' AND NOT EXISTS (
    SELECT 1
    FROM consultation_appointments
    WHERE consultation_request_id = NEW.id AND state = 'active'
  ) THEN
    RAISE EXCEPTION 'booked consultation requires an active appointment' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER orders_snapshot_immutable
BEFORE UPDATE ON orders
FOR EACH ROW EXECUTE FUNCTION rf_reject_order_snapshot_mutation();

CREATE TRIGGER orders_transition_legal
BEFORE UPDATE OF status ON orders
FOR EACH ROW EXECUTE FUNCTION rf_validate_order_transition();

CREATE TRIGGER order_lines_append_only
BEFORE UPDATE OR DELETE ON order_lines
FOR EACH ROW EXECUTE FUNCTION rf_reject_append_only_mutation();

CREATE TRIGGER order_events_append_only
BEFORE UPDATE OR DELETE ON order_events
FOR EACH ROW EXECUTE FUNCTION rf_reject_append_only_mutation();

CREATE TRIGGER payment_attempts_transition_legal
BEFORE UPDATE ON payment_attempts
FOR EACH ROW EXECUTE FUNCTION rf_validate_payment_transition();

CREATE TRIGGER payment_callbacks_append_only
BEFORE UPDATE OR DELETE ON payment_provider_callbacks
FOR EACH ROW EXECUTE FUNCTION rf_reject_append_only_mutation();

CREATE TRIGGER proof_objects_accepted_immutable
BEFORE UPDATE OR DELETE ON proof_objects
FOR EACH ROW EXECUTE FUNCTION rf_reject_accepted_proof_mutation();

CREATE TRIGGER consultation_snapshot_immutable
BEFORE UPDATE ON consultation_requests
FOR EACH ROW EXECUTE FUNCTION rf_reject_consultation_snapshot_mutation();

CREATE TRIGGER consultation_booking_requires_appointment
BEFORE UPDATE OF lifecycle ON consultation_requests
FOR EACH ROW EXECUTE FUNCTION rf_require_appointment_for_booking();

CREATE TRIGGER consultation_activities_append_only
BEFORE UPDATE OR DELETE ON consultation_activities
FOR EACH ROW EXECUTE FUNCTION rf_reject_append_only_mutation();

CREATE TRIGGER audit_events_append_only
BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION rf_reject_append_only_mutation();

CREATE TRIGGER idempotency_keys_append_only
BEFORE UPDATE OR DELETE ON idempotency_keys
FOR EACH ROW EXECUTE FUNCTION rf_reject_append_only_mutation();
