/** Native primitive boundary tests for TTL and opaque identity representation. */
import assert from "node:assert/strict";
import test from "node:test";
import { createD1Fixture } from "../support/d1.js";
import { batch } from "../../src/parallel/agent-a-d1/binding.js";
import { idempotencyClaim, nativeObject, oneRow } from "../../src/parallel/agent-a-d1/common.js";
import { dateMilliseconds, decodeCursor, encodeCursor, epoch, iso, newUuid } from "../../src/parallel/agent-a-d1/identity.js";

const NOW = Date.parse("2027-09-01T00:00:00.000Z");
const ID = "70000000-0000-7000-8000-000000000001";
const OTHER_ID = "70000000-0000-7000-8000-000000000002";

function input(overrides: Record<string, unknown> = {}) {
  return {
    id: ID, scope: "test", route: "test", key: "k".repeat(32), fingerprint: "fingerprint",
    safeResponseReference: "safe-reference", now: NOW, ttlSeconds: 60, ...overrides,
  };
}

test("native idempotency claims honor derived and exact future expiry and reject invalid TTL boundaries", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const derived = idempotencyClaim(db, input());
    await batch(db, [derived.insert, derived.validate]);
    const stored = await db.prepare("SELECT expires_at FROM idempotency_keys WHERE id = ?").bind(ID).first<{ expires_at: number }>();
    assert.equal(stored?.expires_at, NOW + 60_000);

    const exact = idempotencyClaim(db, input({ id: OTHER_ID, key: "j".repeat(32), ttlSeconds: 120, expiresAt: NOW + 120_000 }));
    await batch(db, [exact.insert, exact.validate]);
    assert.equal((await db.prepare("SELECT expires_at FROM idempotency_keys WHERE id = ?").bind(OTHER_ID).first<{ expires_at: number }>()!)?.expires_at, NOW + 120_000);

    for (const overrides of [
      { ttlSeconds: 0 }, { ttlSeconds: -1 }, { ttlSeconds: Number.NaN }, { ttlSeconds: Number.POSITIVE_INFINITY },
      { expiresAt: NOW }, { expiresAt: NOW - 1 }, { expiresAt: NOW + 0.5 },
    ]) {
      assert.throws(() => idempotencyClaim(db, input({ id: OTHER_ID, key: "j".repeat(32), ...overrides })), (error: unknown) =>
        (error as { code?: string }).code === "service_unavailable");
    }
  } finally { await mf.dispose(); }
});

test("native oneRow distinguishes absence from ambiguous primary-key results", () => {
  assert.throws(() => oneRow([]), (error: unknown) => (error as { code?: string }).code === "not_found");
  assert.throws(() => oneRow([{ id: ID }, { id: OTHER_ID }]), (error: unknown) =>
    (error as { name?: string }).name === "D1ServiceUnavailableError");
  assert.equal(oneRow([{ id: ID }]).id, ID);
});

test("native UUIDv7 rejects timestamps outside its 48-bit millisecond field", () => {
  assert.match(newUuid(0xffffffffffff), /^[0-9a-f-]{36}$/u);
  for (const value of [-1, 0x1000000000000, Number.MAX_SAFE_INTEGER, Number.NaN, 1.5]) {
    assert.throws(() => newUuid(value), (error: unknown) => (error as { code?: string }).code === "service_unavailable");
  }
});

test("native object shape rejects arrays, nulls, and primitives without coercion", () => {
  for (const value of [null, [], "synthetic", 1, true]) {
    assert.throws(() => nativeObject(value), (error: unknown) =>
      (error as { code?: string }).code === "invalid_submission");
  }
  const value = { nested: [] };
  assert.equal(nativeObject(value), value);
});

test("native UTC and cursor codecs reject noncanonical or unsafe values", () => {
  const lastCanonical = Date.parse("9999-12-31T23:59:59.999Z");
  assert.equal(iso(lastCanonical), "9999-12-31T23:59:59.999Z");
  assert.equal(epoch(iso(lastCanonical)), lastCanonical);
  for (const value of [lastCanonical + 1, 8_640_000_000_000_000, -1, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => iso(value), (error: unknown) => (error as { code?: string }).code === "service_unavailable");
    assert.throws(() => dateMilliseconds(new Date(value)), (error: unknown) => (error as { code?: string }).code === "invalid_submission");
  }
  for (const value of [
    "2027-02-30T10:00:00.000Z", "2027-01-01T24:00:00.000Z", "2027-01-01T00:00:00Z",
    "+010000-01-01T00:00:00.000Z", "0001-01-01T00:00:00.000Z", "not-a-date",
  ]) {
    assert.throws(() => epoch(value), (error: unknown) => (error as { code?: string }).code === "invalid_submission");
  }
  const cursor = encodeCursor({ at: NOW, id: ID });
  assert.deepEqual(decodeCursor(cursor), { at: NOW, id: ID });
  for (const value of [
    null, [], { at: NOW, id: ID, extra: true }, { at: Number.MAX_SAFE_INTEGER + 1, id: ID },
    { at: NOW, id: "not-a-uuid" }, { at: 1.5, id: ID },
  ]) {
    const encoded = btoa(JSON.stringify(value)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    assert.throws(() => decodeCursor(encoded), (error: unknown) => (error as { code?: string }).code === "invalid_submission");
  }
  assert.throws(() => decodeCursor(`${cursor}=`), (error: unknown) => (error as { code?: string }).code === "invalid_submission");
});
