-- Agent A analytics index. One leading created_at range supports the fused
-- current-state order report without scanning the full order history.
CREATE INDEX orders_analytics_created_at_covering_idx ON orders(
  created_at, status, payment_method, payment_state, total_piastres
);

-- P4 workflow report range indexes are separate and are not fanned out by the
-- order analytics command.
CREATE INDEX consultation_requests_analytics_created_at_idx
  ON consultation_requests(created_at, lifecycle);
CREATE INDEX phone_list_subscribers_analytics_last_submitted_idx
  ON phone_list_subscribers(last_submitted_at, source);
