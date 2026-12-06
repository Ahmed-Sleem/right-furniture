-- P2 least-privilege role baseline. Real credentials and grants are verified again at P0b.

DO $$
BEGIN
  CREATE ROLE rf_app NOLOGIN NOINHERIT;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END;
$$;

DO $$
BEGIN
  CREATE ROLE rf_migrator NOLOGIN NOINHERIT;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END;
$$;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO rf_app, rf_migrator;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO rf_migrator;

GRANT SELECT, INSERT, UPDATE ON customers, orders, payment_attempts, proof_objects,
  consultation_requests, consultation_appointments, phone_list_subscribers TO rf_app;
GRANT SELECT, INSERT ON order_lines, order_events, payment_provider_callbacks,
  consultation_activities, audit_events, idempotency_keys TO rf_app;

REVOKE DELETE ON ALL TABLES IN SCHEMA public FROM rf_app;
REVOKE UPDATE ON order_lines, order_events, payment_provider_callbacks,
  consultation_activities, audit_events, idempotency_keys FROM rf_app;
