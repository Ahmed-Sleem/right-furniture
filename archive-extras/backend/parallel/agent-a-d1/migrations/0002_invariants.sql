-- Native SQLite invariant triggers corresponding to PG 0002.
-- Later forward invariants are in separate 0004–0010 migrations.

CREATE TRIGGER orders_snapshot_immutable
BEFORE UPDATE ON orders FOR EACH ROW
WHEN NEW.public_reference IS NOT OLD.public_reference
  OR NEW.customer_id IS NOT OLD.customer_id
  OR NEW.payment_method IS NOT OLD.payment_method
  OR NEW.catalog_version IS NOT OLD.catalog_version
  OR NEW.subtotal_piastres IS NOT OLD.subtotal_piastres
  OR NEW.delivery_fee_piastres IS NOT OLD.delivery_fee_piastres
  OR NEW.total_piastres IS NOT OLD.total_piastres
  OR NEW.contact_snapshot IS NOT OLD.contact_snapshot
  OR NEW.delivery_snapshot IS NOT OLD.delivery_snapshot
BEGIN
  SELECT RAISE(ABORT, 'order snapshots are immutable');
END;

CREATE TRIGGER orders_transition_legal
BEFORE UPDATE OF status ON orders FOR EACH ROW
WHEN NEW.status IS NOT OLD.status AND NOT (
  (OLD.status = 'new' AND NEW.status IN ('contacted', 'cancelled')) OR
  (OLD.status = 'contacted' AND NEW.status IN ('confirmed', 'cancelled')) OR
  (OLD.status = 'confirmed' AND NEW.status IN ('completed', 'cancelled'))
)
BEGIN
  SELECT RAISE(ABORT, 'illegal order transition');
END;

CREATE TRIGGER order_lines_append_only_update
BEFORE UPDATE ON order_lines FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'order_lines is append-only'); END;
CREATE TRIGGER order_lines_append_only_delete
BEFORE DELETE ON order_lines FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'order_lines is append-only'); END;

CREATE TRIGGER order_events_append_only_update
BEFORE UPDATE ON order_events FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'order_events is append-only'); END;
CREATE TRIGGER order_events_append_only_delete
BEFORE DELETE ON order_events FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'order_events is append-only'); END;

CREATE TRIGGER payment_attempts_transition_legal
BEFORE UPDATE ON payment_attempts FOR EACH ROW
WHEN NEW.method IS NOT OLD.method OR (
  NEW.state IS NOT OLD.state AND NOT (
    (OLD.method = 'cod' AND OLD.state = 'pay_on_delivery' AND NEW.state = 'paid') OR
    (OLD.method = 'instapay' AND OLD.state = 'awaiting_proof' AND NEW.state = 'proof_reserved') OR
    (OLD.method = 'instapay' AND OLD.state = 'proof_reserved' AND NEW.state IN ('awaiting_proof', 'awaiting_manual_check')) OR
    (OLD.method = 'instapay' AND OLD.state = 'awaiting_manual_check' AND NEW.state IN ('paid', 'rejected')) OR
    (OLD.method = 'card' AND OLD.state = 'gateway_initializing' AND NEW.state IN ('awaiting_gateway', 'gateway_unknown', 'failed')) OR
    (OLD.method = 'card' AND OLD.state = 'gateway_unknown' AND NEW.state IN ('awaiting_gateway', 'failed')) OR
    (OLD.method = 'card' AND OLD.state = 'awaiting_gateway' AND NEW.state IN ('paid', 'failed', 'expired', 'voided')) OR
    (OLD.method = 'card' AND OLD.state = 'paid' AND NEW.state = 'refunded')
  )
)
BEGIN
  SELECT RAISE(ABORT, 'illegal payment transition');
END;


CREATE TRIGGER payment_attempts_receipt_mode_immutable
BEFORE UPDATE ON payment_attempts FOR EACH ROW
WHEN NEW.receipt_delivery_mode IS NOT OLD.receipt_delivery_mode
BEGIN
  SELECT RAISE(ABORT, 'receipt delivery mode is immutable');
END;


CREATE TRIGGER payment_callbacks_append_only_update
BEFORE UPDATE ON payment_provider_callbacks FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'payment callbacks are append-only'); END;
CREATE TRIGGER payment_callbacks_append_only_delete
BEFORE DELETE ON payment_provider_callbacks FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'payment callbacks are append-only'); END;

CREATE TRIGGER proof_objects_private_mode
BEFORE INSERT ON proof_objects FOR EACH ROW
WHEN NOT EXISTS (
  SELECT 1 FROM payment_attempts
  WHERE id = NEW.payment_attempt_id AND receipt_delivery_mode = 'private'
)
BEGIN
  SELECT RAISE(ABORT, 'private proof is forbidden for this attempt');
END;

CREATE TRIGGER proof_objects_accepted_immutable_update
BEFORE UPDATE ON proof_objects FOR EACH ROW WHEN OLD.state = 'accepted'
BEGIN SELECT RAISE(ABORT, 'accepted proof is immutable'); END;
CREATE TRIGGER proof_objects_accepted_immutable_delete
BEFORE DELETE ON proof_objects FOR EACH ROW WHEN OLD.state = 'accepted'
BEGIN SELECT RAISE(ABORT, 'accepted proof is immutable'); END;


CREATE TRIGGER consultation_snapshot_immutable
BEFORE UPDATE ON consultation_requests FOR EACH ROW
WHEN NEW.public_reference IS NOT OLD.public_reference
  OR NEW.customer_id IS NOT OLD.customer_id OR NEW.source IS NOT OLD.source
  OR NEW.product_context IS NOT OLD.product_context
  OR NEW.submitted_contact_snapshot IS NOT OLD.submitted_contact_snapshot
BEGIN
  SELECT RAISE(ABORT, 'consultation snapshot is immutable');
END;


CREATE TRIGGER consultation_booking_requires_appointment
BEFORE UPDATE OF lifecycle ON consultation_requests FOR EACH ROW
WHEN NEW.lifecycle = 'booked' AND OLD.lifecycle IS NOT 'booked' AND NOT EXISTS (
  SELECT 1 FROM consultation_appointments
  WHERE consultation_request_id = NEW.id AND state = 'active'
)
BEGIN
  SELECT RAISE(ABORT, 'booked consultation requires an active appointment');
END;

CREATE TRIGGER consultation_activities_append_only_update
BEFORE UPDATE ON consultation_activities FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'consultation activities are append-only'); END;
CREATE TRIGGER consultation_activities_append_only_delete
BEFORE DELETE ON consultation_activities FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'consultation activities are append-only'); END;

CREATE TRIGGER audit_events_append_only_update
BEFORE UPDATE ON audit_events FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'audit events are append-only'); END;
CREATE TRIGGER audit_events_append_only_delete
BEFORE DELETE ON audit_events FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'audit events are append-only'); END;

CREATE TRIGGER idempotency_keys_append_only_update
BEFORE UPDATE ON idempotency_keys FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'idempotency keys are append-only'); END;
CREATE TRIGGER idempotency_keys_append_only_delete
BEFORE DELETE ON idempotency_keys FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'idempotency keys are append-only'); END;

CREATE TRIGGER orders_payment_transition_legal
BEFORE UPDATE OF payment_state ON orders FOR EACH ROW
WHEN NEW.payment_state IS NOT OLD.payment_state AND NOT (
  (OLD.payment_method = 'cod' AND OLD.payment_state = 'pay_on_delivery' AND NEW.payment_state = 'paid') OR
  (OLD.payment_method = 'instapay' AND OLD.payment_state = 'awaiting_proof' AND NEW.payment_state = 'proof_reserved') OR
  (OLD.payment_method = 'instapay' AND OLD.payment_state = 'proof_reserved' AND NEW.payment_state IN ('awaiting_proof', 'awaiting_manual_check')) OR
  (OLD.payment_method = 'instapay' AND OLD.payment_state = 'awaiting_manual_check' AND NEW.payment_state IN ('paid', 'rejected')) OR
  (OLD.payment_method = 'card' AND OLD.payment_state = 'gateway_initializing' AND NEW.payment_state IN ('awaiting_gateway', 'gateway_unknown', 'failed')) OR
  (OLD.payment_method = 'card' AND OLD.payment_state = 'gateway_unknown' AND NEW.payment_state IN ('awaiting_gateway', 'failed')) OR
  (OLD.payment_method = 'card' AND OLD.payment_state = 'awaiting_gateway' AND NEW.payment_state IN ('paid', 'failed', 'expired', 'voided')) OR
  (OLD.payment_method = 'card' AND OLD.payment_state = 'paid' AND NEW.payment_state = 'refunded')
)
BEGIN
  SELECT RAISE(ABORT, 'illegal order payment transition');
END;


CREATE TRIGGER payment_attempts_correlation_immutable
BEFORE UPDATE ON payment_attempts FOR EACH ROW
WHEN (
  NEW.provider_order_id IS NOT OLD.provider_order_id
    AND NOT (OLD.provider_order_id IS NULL AND NEW.provider_order_id IS NOT NULL)
) OR (
  NEW.provider_intention_id IS NOT OLD.provider_intention_id
    AND NOT (OLD.provider_intention_id IS NULL AND NEW.provider_intention_id IS NOT NULL)
) OR (
  NEW.provider_transaction_id IS NOT OLD.provider_transaction_id
    AND NOT (OLD.provider_transaction_id IS NULL AND NEW.provider_transaction_id IS NOT NULL)
)
BEGIN
  SELECT RAISE(ABORT, 'payment correlation is immutable after binding');
END;

CREATE TRIGGER phone_list_subscribers_identity_immutable
BEFORE UPDATE ON phone_list_subscribers FOR EACH ROW
WHEN NEW.id IS NOT OLD.id OR NEW.primary_mobile_e164 IS NOT OLD.primary_mobile_e164
  OR NEW.first_submitted_at IS NOT OLD.first_submitted_at
BEGIN
  SELECT RAISE(ABORT, 'subscriber identity is immutable');
END;

CREATE TRIGGER phone_list_subscribers_count_monotonic
BEFORE UPDATE OF submit_count ON phone_list_subscribers FOR EACH ROW
WHEN NEW.submit_count <> OLD.submit_count + 1
BEGIN
  SELECT RAISE(ABORT, 'subscriber count must increase by one');
END;
