/** Native A2a ledger tests: real workerd D1, no Telegram network or selected runtime activation. */
import assert from "node:assert/strict";
import test from "node:test";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { D1TelegramDeliveryLedger, telegramEnqueueStatements } from "../src/parallel/agent-a-d1/telegram-ledger.js";
import { batch, type D1DatabaseLike, type D1PreparedStatementLike, type D1ResultLike } from "../src/parallel/agent-a-d1/binding.js";
import { D1DomainError, D1ServiceUnavailableError } from "../src/parallel/agent-a-d1/errors.js";
import { D1OrderRepository } from "../src/parallel/agent-a-d1/orders.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { parseP5OrderSubmission } from "../src/workflows/p5-validation.js";
import { formatTelegramOrder } from "../src/notifications/telegram-order.js";
import { deliverTelegramPart, TelegramDeliveryLedger } from "../src/notifications/telegram-ledger.js";
import { telegramDeliveryDecision, TELEGRAM_DELIVERY_POLICY as POLICY } from "../src/notifications/telegram-delivery-policy.js";
import type { TelegramOutcome, TelegramSender } from "../src/notifications/telegram-transport.js";
import { withD1BusinessRequest } from "../src/adapters/d1-business-request.js";
import { createD1Fixture, splitSqlStatements } from "./support/d1.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT, p5OrderBody } from "./support/p5-fixtures.js";

const DEST = "-1001234567890", OTHER = "-1001234567891";
const id = (n: number) => `b0000000-0000-7000-8000-${String(n).padStart(12, "0")}`;
async function migrate(db: D1DatabaseLike) {
  const sql = await readFile(new URL("../parallel/agent-a-d1/extensions/0011_telegram_delivery_ledger.sql", import.meta.url), "utf8");
  for (const part of splitSqlStatements(sql)) await db.prepare(part).run();
}
async function fixture() {
  const local = await createD1Fixture();
  try {
    await migrate(local.db); let now = P5_NOW;
    const repo = new D1OrderRepository(local.db, validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT), { now: () => now });
    const input = parseP5OrderSubmission(p5OrderBody("q".repeat(40), { payment_method: "cod" })); const quote = repo.quote(input);
    await repo.createOrder(input, { catalogVersion: quote.catalogVersion, items: input.items, expiresAt: quote.expiresAt }, "native-ledger-key-".padEnd(40, "x"), "rf_native_telegram_request_0001");
    const order = (await local.db.prepare("SELECT id FROM orders").first<{ id: string }>())!;
    const event = (await local.db.prepare("SELECT id FROM order_events WHERE event_type='order_requested'").first<{ id: string }>())!;
    const eventInsert = (n: number, type = "order_contacted") => local.db.prepare("INSERT INTO order_events(id,order_id,event_type,request_id,created_at) VALUES(?,?,?,'rf_native_telegram_request_0001',?)").bind(id(n), order.id, type, now);
    return { ...local, repo, orderId: order.id, eventId: event.id, eventInsert, now: () => now,
      advance: (ms: number) => { now += ms; }, ledger: new D1TelegramDeliveryLedger(local.db, () => now) };
  } catch (error) { await local.mf.dispose(); throw error; }
}

test("native Telegram enqueue is atomic with real business event and exact immutable manifest replay", async () => {
  const f = await fixture();
  try {
    const texts = formatTelegramOrder({ eventId: id(1), event: "order_contacted", occurredAt: new Date(f.now()).toISOString(), transferCode: null,
      dashboardOrigin: "https://staff.synthetic.test", order: await f.repo.getOrder(f.orderId) });
    const captured = telegramEnqueueStatements(f.db, id(1), DEST, texts, f.now()); assert.equal(captured.length, 4);
    await batch(f.db, [f.eventInsert(1), ...captured]); await f.ledger.enqueue(id(1), DEST, texts);
    const stored = await f.db.prepare("SELECT content FROM telegram_delivery_parts WHERE event_id=? ORDER BY part").bind(id(1)).all<{ content: string }>();
    assert.deepEqual(stored.results.map((r) => r.content), texts);
    for (const conflict of [["different"], [...texts, "extra"]]) await assert.rejects(() => f.ledger.enqueue(id(1), DEST, conflict), D1DomainError);
    assert.equal((await f.ledger.status(id(1), DEST))!.parts, texts.length);
    await f.db.prepare("CREATE TRIGGER native_ledger_injected_failure BEFORE INSERT ON telegram_delivery_parts WHEN NEW.event_id='b0000000-0000-7000-8000-000000000002' BEGIN SELECT RAISE(ABORT,'synthetic'); END").run();
    await assert.rejects(() => batch(f.db, [f.eventInsert(2), ...telegramEnqueueStatements(f.db, id(2), OTHER, ["bounded"], f.now())]), D1ServiceUnavailableError);
    assert.equal(await f.db.prepare("SELECT id FROM order_events WHERE id=?").bind(id(2)).first(), null);
    assert.equal(await f.db.prepare("SELECT destination FROM telegram_destinations WHERE destination=?").bind(OTHER).first(), null);
    assert.equal((await f.repo.getOrder(f.orderId)).paymentState, "pay_on_delivery");
  } finally { await f.mf.dispose(); }
});

test("native Telegram concurrent independent claimers share destination pacing and unique leases", async () => {
  const f = await fixture();
  try {
    await f.db.batch([f.eventInsert(1), f.eventInsert(2)]); await f.ledger.enqueue(id(1), DEST, ["one"]); await f.ledger.enqueue(id(2), DEST, ["two"]);
    const independent = new D1TelegramDeliveryLedger(f.db, f.now);
    const claims = await Promise.all([f.ledger.claim(DEST), independent.claim(DEST)]); const claimed = claims.filter((v) => v !== undefined);
    assert.equal(claimed.length, 1); assert.ok(claimed[0]); assert.equal(claimed[0].eventId, id(1));
    assert.equal(await f.ledger.finish(claimed[0], { kind: "accepted", messageId: 42 }), true);
    assert.equal(await f.ledger.finish(claimed[0], { kind: "accepted", messageId: 43 }), false);
    f.advance(3099); assert.equal(await independent.claim(DEST), undefined); f.advance(1);
    assert.equal((await independent.claim(DEST))!.eventId, id(2));
    await f.ledger.enqueue(id(1), OTHER, ["other group"]); assert.ok(await independent.claim(OTHER));
    await f.ledger.enqueue(id(1), DEST, ["one"]); assert.deepEqual(await f.ledger.status(id(1), DEST), { state: "accepted", parts: 1, accepted: 1 });
  } finally { await f.mf.dispose(); }
});

test("native Telegram expired lease is uncertain and stale sender cannot acknowledge or impose cooldown", async () => {
  const f = await fixture();
  try {
    await f.ledger.enqueue(f.eventId, DEST, ["one"]); const old = (await f.ledger.claim(DEST))!;
    f.advance(60000); assert.deepEqual(await f.ledger.status(f.eventId, DEST), { state: "unknown", parts: 1, accepted: 0 });
    const renewed = (await f.ledger.claim(DEST))!; assert.notEqual(renewed.leaseId, old.leaseId);
    const cooldown = await f.db.prepare("SELECT next_send_at FROM telegram_destinations").first();
    assert.equal(await f.ledger.finish(old, { kind: "rejected", reason: "rate_limit", retryAfterSeconds: 86400 }), false);
    assert.deepEqual(await f.db.prepare("SELECT next_send_at FROM telegram_destinations").first(), cooldown);
    assert.equal(await f.ledger.finish(old, { kind: "accepted", messageId: 41 }), false);
    assert.equal(await f.ledger.finish(renewed, { kind: "accepted", messageId: 42 }), true);
    assert.equal((await f.ledger.status(f.eventId, DEST))!.state, "accepted");
  } finally { await f.mf.dispose(); }
});

test("native Telegram unknown retry is finite and expired fifth sender projects dead without resetting history", async () => {
  const f = await fixture();
  try {
    await f.ledger.enqueue(f.eventId, DEST, ["one"]);
    for (let attempt = 1; attempt <= 5; attempt++) {
      const part = await f.ledger.claim(DEST); assert.ok(part);
      if (attempt === 5) break;
      assert.equal(await f.ledger.finish(part, { kind: "unknown" }), true);
      assert.equal(await f.ledger.retryAfterSeconds(f.eventId, DEST), 10);
      f.advance(9999); assert.equal(await f.ledger.claim(DEST), undefined); f.advance(1);
    }
    f.advance(60000); assert.equal((await f.ledger.status(f.eventId, DEST))!.state, "dead");
    assert.equal(await f.ledger.claim(DEST), undefined);
    const row = (await f.db.prepare("SELECT state,attempts FROM telegram_delivery_parts").first())!; assert.deepEqual(row, { state: "dead", attempts: 5 });
    await f.ledger.enqueue(f.eventId, DEST, ["one"]); assert.equal((await f.ledger.status(f.eventId, DEST))!.state, "dead");
  } finally { await f.mf.dispose(); }
});

test("native Telegram provider rate limit paces other events and fifth retry becomes terminal", async () => {
  const f = await fixture();
  try {
    await f.db.batch([f.eventInsert(1)]); await f.ledger.enqueue(f.eventId, DEST, ["one"]); await f.ledger.enqueue(id(1), DEST, ["two"]);
    const part = (await f.ledger.claim(DEST, f.eventId))!;
    assert.equal(await f.ledger.finish(part, { kind: "rejected", reason: "rate_limit", retryAfterSeconds: 90 }), true);
    assert.equal(await f.ledger.retryAfterSeconds(f.eventId, DEST), 90);
    f.advance(89999); assert.equal(await f.ledger.claim(DEST, id(1)), undefined); f.advance(1); assert.ok(await f.ledger.claim(DEST, id(1)));
    for (let n = 2; n <= 5; n++) { f.advance(60000); const next = (await f.ledger.claim(DEST, f.eventId))!; assert.ok(next); await f.ledger.finish(next, { kind: "rejected", reason: "rate_limit", retryAfterSeconds: 1 }); }
    assert.equal((await f.ledger.status(f.eventId, DEST))!.state, "dead");
  } finally { await f.mf.dispose(); }
});

test("native Telegram schema preserves payload terminal evidence and relational checks against raw mutations", async () => {
  const f = await fixture();
  try {
    await f.ledger.enqueue(f.eventId, DEST, ["one", "two"], "caption");
    for (const sql of ["UPDATE telegram_delivery_parts SET content='changed'", "UPDATE telegram_delivery_events SET part_count=1", "DELETE FROM telegram_delivery_parts", "DELETE FROM telegram_delivery_events", "DELETE FROM telegram_destinations", "UPDATE telegram_destinations SET next_send_at=0", "UPDATE telegram_delivery_parts SET state='accepted',message_id=1 WHERE kind='document'"])
      await assert.rejects(() => f.db.prepare(sql).run());
    await assert.rejects(() => f.db.prepare("UPDATE telegram_delivery_parts SET content='changed',state='sending',attempts=1,lease_id=?,lease_until=?,due_at=? WHERE part=1").bind(id(99), f.now()+60000, f.now()+60000).run());
    const part = (await f.ledger.claim(DEST))!; await f.ledger.finish(part, { kind: "accepted", messageId: 42 });
    await assert.rejects(() => f.db.prepare("UPDATE telegram_delivery_parts SET due_at=due_at+1 WHERE state='accepted'").run());
    await assert.rejects(() => f.db.prepare("INSERT INTO telegram_delivery_events(event_id,destination,part_count) VALUES(?,?,1)").bind(id(99), DEST).run());
    assert.deepEqual(await f.ledger.status(f.eventId, DEST), { state: "pending", parts: 3, accepted: 1 });
  } finally { await f.mf.dispose(); }
});

test("native Telegram receipt event cannot send before native current-generation authority is installed", async () => {
  const f = await fixture();
  try {
    await f.db.batch([f.eventInsert(1, "instapay_receipt_forwarding_requested")]);
    await f.ledger.enqueue(id(1), DEST, ["receipt details"], "receipt caption");
    assert.equal(await f.ledger.claim(DEST, id(1), true), undefined);
    await assert.rejects(() => f.db.prepare("UPDATE telegram_delivery_parts SET state='sending',attempts=1,lease_id=?,lease_until=?,due_at=? WHERE event_id=? AND part=0").bind(id(99), f.now()+60000, f.now()+60000, id(1)).run());
    assert.deepEqual(await f.ledger.status(id(1), DEST), { state: "pending", parts: 2, accepted: 0 });
    assert.equal((await f.repo.getOrder(f.orderId)).paymentState, "pay_on_delivery");
    assert.equal(await f.db.prepare("SELECT name FROM sqlite_master WHERE name='telegram_receipts'").first(), null);
  } finally { await f.mf.dispose(); }
});

test("native Telegram reuses shared sender and never reports provider acceptance without database acknowledgement", async () => {
  const f = await fixture();
  try {
    await f.ledger.enqueue(f.eventId, DEST, ["one"]); let sends = 0;
    const sender: TelegramSender = { destination: DEST, sendText: async () => { sends++; return { kind: "accepted", messageId: 42 }; }, sendDocument: async () => { throw new Error("no bytes in background"); } };
    const controller = new AbortController(); controller.abort(); assert.equal(await deliverTelegramPart(f.ledger, sender, DEST, { signal: controller.signal }), "idle"); assert.equal(sends, 0);
    await f.db.prepare("CREATE TRIGGER native_ack_failure BEFORE UPDATE ON telegram_delivery_parts WHEN NEW.state='accepted' BEGIN SELECT RAISE(ABORT,'synthetic'); END").run();
    await assert.rejects(() => deliverTelegramPart(f.ledger, sender, DEST), D1ServiceUnavailableError); assert.equal(sends, 1);
    assert.equal((await f.ledger.status(f.eventId, DEST))!.accepted, 0);
    await f.db.prepare("DROP TRIGGER native_ack_failure").run(); f.advance(60000);
    assert.equal(await deliverTelegramPart(f.ledger, sender, DEST), "accepted"); assert.equal(sends, 2, "a lost acknowledgement may duplicate an external message");
  } finally { await f.mf.dispose(); }
});

test("native Telegram malformed inputs and outcomes fail before I/O using the shared decision owner", async () => {
  let entries = 0;
  const db: D1DatabaseLike = { prepare() { entries++; throw new Error("unexpected I/O"); }, async batch() { entries++; return []; } };
  const ledger = new D1TelegramDeliveryLedger(db, () => P5_NOW);
  for (const texts of [undefined, [], new Array(1), [null], [""], ["x".repeat(4097)], Array(64).fill("x")]) await assert.rejects(() => ledger.enqueue(id(1), DEST, texts as never), D1DomainError);
  for (const target of [null, {}, "1", "-0", "-9999999999999999"]) await assert.rejects(() => ledger.claim(target as never), D1DomainError);
  for (const outcome of [null, {}, [], { kind: "other" }, { kind: "accepted", messageId: 0 }, { kind: "accepted", messageId: 0.5 }, { kind: "rejected", reason: "other" }, { kind: "rejected", reason: "rate_limit" }, { kind: "rejected", reason: "rate_limit", retryAfterSeconds: 86401 }]) {
    assert.throws(() => telegramDeliveryDecision("text", outcome as never));
    await assert.rejects(() => ledger.finish({ eventId: id(1), destination: DEST, part: 0, leaseId: id(2), kind: "text", content: "safe" }, outcome as never), D1DomainError);
  }
  for (const outcome of [{ kind: "accepted", messageId: 1 }, { kind: "accepted", messageId: 1, fileId: "bad value" }]) assert.throws(() => telegramDeliveryDecision("document", outcome as never));
  assert.equal(telegramDeliveryDecision("document", { kind: "accepted", messageId: 1, fileId: "synthetic_file" }).fileId, "synthetic_file");
  await assert.rejects(() => new D1TelegramDeliveryLedger(db, () => Number.MAX_SAFE_INTEGER).claim(DEST), D1DomainError);
  await assert.rejects(() => new D1TelegramDeliveryLedger(db, () => NaN).enqueue(id(1), DEST, ["safe"]), D1DomainError);
  assert.equal(entries, 0); assert.equal(Object.isFrozen(POLICY), true);
});

test("native Telegram maximum manifest has bounded command count and indexed claim metadata", async () => {
  const f = await fixture();
  try {
    const counts: number[] = []; const observed: D1DatabaseLike = { prepare: f.db.prepare.bind(f.db), batch: async (statements) => { counts.push(statements.length); return (f.db as D1DatabaseLike).batch(statements); } };
    const ledger = new D1TelegramDeliveryLedger(observed, f.now);
    await ledger.enqueue(f.eventId, DEST, Array(63).fill("x".repeat(4096)), "c".repeat(1024));
    assert.equal((await ledger.status(f.eventId, DEST))!.parts, 64);
    const part = (await ledger.claim(DEST))!; assert.ok(part); await ledger.finish(part, { kind: "accepted", messageId: 42 });
    assert.deepEqual(counts, [4,3,2]);
    const plan = await f.db.prepare("EXPLAIN QUERY PLAN SELECT p.rowid FROM telegram_delivery_parts p WHERE p.destination=? AND p.state IN ('pending','retry','unknown','sending') ORDER BY p.due_at,p.event_id,p.part LIMIT 1").bind(DEST).all();
    assert.match(JSON.stringify(plan.results), /telegram_delivery_due_idx/u);
    const counters = await f.db.prepare("SELECT count(*) AS n FROM telegram_delivery_parts").all();
    assert.equal(counters.results[0]!.n, 64); assert.equal(typeof counters.meta.rows_read, "number");
  } finally { await f.mf.dispose(); }
});

test("native Telegram malformed native results fail closed rather than returning idle or accepted", async () => {
  const f = await fixture();
  try {
    await f.ledger.enqueue(f.eventId, DEST, ["one"]);
    const malformed: D1DatabaseLike = { prepare: f.db.prepare.bind(f.db), async batch(statements) { const results = await (f.db as D1DatabaseLike).batch(statements); return results.map((r, i) => i === 1 ? { ...r, results: [{ part: 0 }] } : r) as readonly D1ResultLike[]; } };
    await assert.rejects(() => new D1TelegramDeliveryLedger(malformed, f.now).claim(DEST), D1ServiceUnavailableError);
    const queryBad: D1DatabaseLike = { prepare() { const stmt: D1PreparedStatementLike = { bind() { return stmt; }, async all<Row>() { return { success: true, results: [{ state: "accepted", count: 2, part_count: 1 }] as unknown as Row[] }; }, async run() { throw new Error("unexpected write"); } }; return stmt; }, batch: f.db.batch.bind(f.db) };
    await assert.rejects(() => new D1TelegramDeliveryLedger(queryBad, f.now).status(f.eventId, DEST), D1ServiceUnavailableError);
    await assert.rejects(() => new D1TelegramDeliveryLedger(queryBad, f.now).retryAfterSeconds(f.eventId, DEST), D1ServiceUnavailableError);
  } finally { await f.mf.dispose(); }
});

test("native Telegram accepted evidence survives an independent persistent D1 restart without resend", async () => {
  const directory = await mkdtemp(join(tmpdir(), "rf-native-telegram-")); let local: Awaited<ReturnType<typeof createD1Fixture>> | undefined;
  try {
    local = await createD1Fixture({ persist: directory }); await migrate(local.db);
    // Persist minimal real parent rows; ledger must survive process/binding retirement, not an in-memory model.
    await local.db.prepare("INSERT INTO customers(id,primary_mobile_e164,latest_name,first_activity_at,last_activity_at) VALUES(?,'+201012345678','Synthetic',?,?)").bind(id(1), P5_NOW, P5_NOW).run();
    await local.db.prepare("INSERT INTO orders(id,public_reference,customer_id,status,payment_method,payment_state,catalog_version,subtotal_piastres,delivery_fee_piastres,total_piastres,contact_snapshot,delivery_snapshot,revision,created_at,updated_at) VALUES(?,'RF-ORDER-PERSISTENT',?,'new','cod','pay_on_delivery','native',1,100000,100001,'{}','{}',0,?,?)").bind(id(2), id(1), P5_NOW, P5_NOW).run();
    await local.db.prepare("INSERT INTO order_events(id,order_id,event_type,request_id,created_at) VALUES(?,?,'order_requested','rf_native_telegram_restart_0001',?)").bind(id(3), id(2), P5_NOW).run();
    let ledger = new D1TelegramDeliveryLedger(local.db, () => P5_NOW); await ledger.enqueue(id(3), DEST, ["persistent"]);
    await ledger.finish((await ledger.claim(DEST))!, { kind: "accepted", messageId: 42 }); await local.mf.dispose(); local = undefined;
    local = await createD1Fixture({ persist: directory, migrate: false });
    assert.notEqual(await local.db.prepare("SELECT name FROM sqlite_master WHERE name='telegram_delivery_parts'").first(), null, "ledger schema/data must be on disk, not an in-memory fake restart");
    ledger = new D1TelegramDeliveryLedger(local.db, () => P5_NOW+100000);
    assert.deepEqual(await ledger.status(id(3), DEST), { state: "accepted", parts: 1, accepted: 1 }); assert.equal(await ledger.claim(DEST), undefined);
    assert.equal((await local.db.prepare("SELECT message_id FROM telegram_delivery_parts").first())!.message_id, 42);
  } finally { if (local) await local.mf.dispose(); await rm(directory, { recursive: true, force: true }); }
});

test("native Telegram request retirement prevents late provider acknowledgement from entering a database batch", async () => {
  const f = await fixture();
  try {
    await f.ledger.enqueue(f.eventId, DEST, ["one"]); const parent = new AbortController(); let release!: (outcome: TelegramOutcome) => void; let enter!: () => void; const entered = new Promise<void>((resolve) => { enter = resolve; });
    const provider = new Promise<TelegramOutcome>((resolve) => { release = resolve; });
    const sender: TelegramSender = { destination: DEST, sendText: async () => { enter(); return provider; }, sendDocument: async () => { throw new Error("no document"); } };
    const pending = withD1BusinessRequest(f.db, parent.signal, async (db) => deliverTelegramPart(new D1TelegramDeliveryLedger(db, f.now), sender, DEST)).then(() => "accepted", () => "interrupted");
    try { await entered; parent.abort(); assert.equal(await pending, "interrupted"); }
    finally { release({ kind: "accepted", messageId: 42 }); }
    await setImmediate(); assert.equal((await f.ledger.status(f.eventId, DEST))!.accepted, 0);
    assert.equal((await f.db.prepare("SELECT state FROM telegram_delivery_parts").first())!.state, "sending");
  } finally { await f.mf.dispose(); }
});

test("native Telegram documents require explicit live bytes and preserve original transient file acknowledgement", async () => {
  const f = await fixture();
  try {
    await f.ledger.enqueue(f.eventId, DEST, ["details"], "caption");
    const text = (await f.ledger.claim(DEST))!; await f.ledger.finish(text, { kind: "accepted", messageId: 41 }); f.advance(3100);
    assert.equal(await f.ledger.claim(DEST), undefined); assert.equal(await f.ledger.claim(DEST, f.eventId), undefined);
    await assert.rejects(() => f.ledger.claim(DEST, undefined, true), D1DomainError);
    const bytes = new Uint8Array(2097152).fill(97); let count = 0;
    const sender: TelegramSender = { destination: DEST, sendText: async () => { throw new Error("already acknowledged text"); }, sendDocument: async (file, caption) => { count++; assert.equal(file, bytes); assert.equal(caption, "caption"); return { kind: "accepted", messageId: 42, fileId: "synthetic_native_file" }; } };
    assert.equal(await deliverTelegramPart(f.ledger, sender, DEST, { eventId: f.eventId, bytes }), "accepted");
    assert.equal(count, 1); assert.deepEqual(await f.ledger.status(f.eventId, DEST), { state: "accepted", parts: 2, accepted: 2 });
    assert.equal((await f.db.prepare("SELECT file_id FROM telegram_delivery_parts WHERE kind='document'").first())!.file_id, "synthetic_native_file");
    assert.equal((await f.repo.getOrder(f.orderId)).paymentState, "pay_on_delivery", "standalone transport ledger acceptance is never receipt/payment authority");
  } finally { await f.mf.dispose(); }
});

test("native Telegram lazy exhaustion maintenance is capped at sixty-four rows while status remains truthful", async () => {
  const f = await fixture();
  try {
    await f.db.batch([f.eventInsert(1)]); await f.ledger.enqueue(f.eventId, DEST, Array(63).fill("one")); await f.ledger.enqueue(id(1), DEST, Array(63).fill("two"));
    // Raw driver simulates five consecutive dead senders for 126 parts, without bypassing transition triggers.
    for (let n=0; n<5; n++) await f.db.prepare("UPDATE telegram_delivery_parts SET state='sending',attempts=attempts+1,lease_id=?,lease_until=?,due_at=?").bind(id(n+10), f.now()+60000, f.now()+60000).run();
    f.advance(60000); assert.equal((await f.ledger.status(f.eventId, DEST))!.state, "dead");
    assert.equal(await f.ledger.claim(DEST), undefined);
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM telegram_delivery_parts WHERE state='dead'").first())!.n, 64);
    assert.equal(await f.ledger.claim(DEST), undefined);
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM telegram_delivery_parts WHERE state='dead'").first())!.n, 126);
  } finally { await f.mf.dispose(); }
});

test("native Telegram failed acknowledgement batch rolls back the destination cooldown as well as the part", async () => {
  const f = await fixture();
  try {
    await f.ledger.enqueue(f.eventId, DEST, ["one"]); const part = (await f.ledger.claim(DEST))!;
    const before = await f.db.prepare("SELECT next_send_at FROM telegram_destinations").first();
    await f.db.prepare("CREATE TRIGGER native_cooldown_failure BEFORE UPDATE ON telegram_delivery_parts WHEN NEW.state='retry' BEGIN SELECT RAISE(ABORT,'synthetic'); END").run();
    await assert.rejects(() => f.ledger.finish(part, { kind: "rejected", reason: "rate_limit", retryAfterSeconds: 90 }), D1ServiceUnavailableError);
    assert.deepEqual(await f.db.prepare("SELECT next_send_at FROM telegram_destinations").first(), before);
    assert.equal((await f.ledger.status(f.eventId, DEST))!.state, "sending");
    await f.db.prepare("DROP TRIGGER native_cooldown_failure").run();
    assert.equal(await f.ledger.finish(part, { kind: "rejected", reason: "permission" }), true);
    assert.equal((await f.ledger.status(f.eventId, DEST))!.state, "dead");
  } finally { await f.mf.dispose(); }
});


test("native and legacy Telegram ledgers share malformed acknowledgement policy without persistence I/O", async () => {
  let calls = 0;
  const legacy = new TelegramDeliveryLedger({ query: async () => { calls++; return { rows: [] }; }, exec: async () => { calls++; } });
  const part = { eventId: id(1), destination: DEST, part: 0, kind: "text", content: "synthetic", leaseId: id(2) } as const;
  for (const outcome of [{ kind: "accepted", messageId: 0 }, { kind: "rejected", reason: "rate_limit" }, { kind: "rejected", reason: "rate_limit", retryAfterSeconds: 86401 }]) await assert.rejects(() => legacy.finish(part, outcome as never));
  assert.equal(calls, 0);
});
