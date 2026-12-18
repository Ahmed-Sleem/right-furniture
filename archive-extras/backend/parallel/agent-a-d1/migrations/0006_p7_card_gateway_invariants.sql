-- Native D1 translation of PostgreSQL 0006 dormant card-state race guard.
-- The payment triggers in 0002 retain the dormant card state family; no provider is configured.

CREATE UNIQUE INDEX payment_attempts_one_attempt_per_order ON payment_attempts(order_id);
