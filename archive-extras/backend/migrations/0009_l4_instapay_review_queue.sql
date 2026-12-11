-- Forward-only query support: existing manual_reference uniqueness already indexes exact-code lookup.
-- These cover the two queue orderings without rewriting records or expanding payment authority.
CREATE INDEX payment_attempts_instapay_state_queue_idx
  ON payment_attempts (state, created_at DESC, id DESC) WHERE method = 'instapay';
CREATE INDEX payment_attempts_instapay_queue_idx
  ON payment_attempts (created_at DESC, id DESC) WHERE method = 'instapay';
