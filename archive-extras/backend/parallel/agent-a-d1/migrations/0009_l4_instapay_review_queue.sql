-- Native D1 translation of PostgreSQL 0009 protected review queue indexes.

CREATE INDEX payment_attempts_instapay_state_queue_idx
  ON payment_attempts(state, created_at DESC, id DESC) WHERE method = 'instapay';
CREATE INDEX payment_attempts_instapay_queue_idx
  ON payment_attempts(created_at DESC, id DESC) WHERE method = 'instapay';
