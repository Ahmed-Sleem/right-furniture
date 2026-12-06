import assert from "node:assert/strict";
import test from "node:test";

import { claimIdempotency, IdempotencyReplayExpiredError } from "../src/persistence/idempotency.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./support/pglite.js";

const NOW = Date.parse("2027-05-01T10:00:00.000Z");

function input(now: number): Parameters<typeof claimIdempotency>[1] {
  return {
    scope: "public",
    route: "/synthetic/idempotency",
    key: "synthetic-idempotency-key-000000000001",
    fingerprint: "synthetic-fingerprint",
    safeResponseReference: "RF-SYNTHETIC-IDEMPOTENCY-0001",
    now,
    ttlSeconds: 60,
    idFactory: () => "10000000-0000-7000-8000-000000000001",
  };
}

test("P2 idempotency TTL ends replay eligibility while preserving the append-only key history", async () => {
  const database = await createMigratedSyntheticDatabase();
  const executor = pgliteExecutor(database);
  try {
    assert.equal(await claimIdempotency(executor, input(NOW)), undefined);
    assert.equal(await claimIdempotency(executor, input(NOW + 59_999)), "RF-SYNTHETIC-IDEMPOTENCY-0001");
    await assert.rejects(
      () => claimIdempotency(executor, input(NOW + 60_000)),
      IdempotencyReplayExpiredError,
      "an exact-expiry retry must not replay its stale response",
    );
    const records = await executor.query<{ count: string }>("SELECT count(*)::text AS count FROM idempotency_keys;");
    assert.equal(records.rows[0]?.count, "1", "expiry must not recycle an append-only key into another write");
  } finally {
    await database.close();
  }
});
