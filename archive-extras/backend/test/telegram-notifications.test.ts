import assert from "node:assert/strict";
import test from "node:test";
import { createTelegramSender, splitTelegramText, TELEGRAM_LIMITS, type TelegramFetch, type TelegramSender } from "../src/notifications/telegram-transport.js";
import { formatTelegramOrder } from "../src/notifications/telegram-order.js";
import { TelegramDeliveryLedger, deliverTelegramPart } from "../src/notifications/telegram-ledger.js";
import { P5OrderRepository, type P5OrderDetail } from "../src/workflows/p5-repository.js";
import { parseP5OrderSubmission } from "../src/workflows/p5-validation.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { withinTransaction } from "../src/database-boundary.js";
import { pgliteExecutor, createMigratedSyntheticDatabase } from "./support/pglite.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT, createSequenceFactory, createOrderReferenceFactory, p5OrderBody, p5Key } from "./support/p5-fixtures.js";

// Synthetic, non-working credentials only; tests never use fetch or real Telegram.
const target = { destination: "-1001234567890", dashboardOrigin: "https://staff.synthetic-shop.test" };
const config = { botToken: `123456:${"SYNTHETIC_".repeat(4)}`, chatId: target.destination };
const accepted = (document = false, overrides: Record<string, unknown> = {}) => ({ ok: true, result: {
  message_id: 42, chat: { id: Number(target.destination) }, ...(document ? { document: { file_id: "synthetic_file_id" } } : { text: "hello" }), ...overrides,
} });
const sender = (fetcher: TelegramFetch, timeout = 1000) => createTelegramSender(config, fetcher, timeout);
const json = (value: unknown, status = 200) => Response.json(value, { status });
async function fixture(method: "cod" | "instapay" = "cod") {
  const database = await createMigratedSyntheticDatabase(); const executor = pgliteExecutor(database);
  const repository = new P5OrderRepository(executor, validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT), {
    now: () => P5_NOW, idFactory: createSequenceFactory(), publicReferenceFactory: createOrderReferenceFactory(), telegram: target,
  });
  const submission = parseP5OrderSubmission(p5OrderBody("x".repeat(40), { payment_method: method }));
  const quote = { catalogVersion: submission.catalogVersion, items: submission.items, expiresAt: new Date(P5_NOW + 60_000).toISOString() };
  const create = () => repository.createOrder(submission, quote, p5Key("telegram"), "synthetic-telegram");
  await create();
  const row = (await executor.query<{ id: string }>("SELECT id FROM orders;")).rows[0]!;
  const event = (await executor.query<{ id: string }>("SELECT id FROM order_events WHERE event_type = 'order_requested';")).rows[0]!;
  let now = P5_NOW;
  return { database, executor, repository, create, orderId: row.id, eventId: event.id,
    ledger: new TelegramDeliveryLedger(executor, () => now), advance: (ms = 3101) => { now += ms; } };
}

// Transport contract: verify the exact provider acknowledgement, never just HTTP200 or a text test.
test("Telegram text and document posts use fixed destination, original bytes and unpaid bounded POSTs", async () => {
  let count = 0;
  const api = sender(async (url, init) => {
    count++;
    assert.equal(init.method, "POST"); assert.equal(init.redirect, "error"); assert.ok(init.signal);
    assert.equal(url, `https://api.telegram.org/bot${config.botToken}/${count === 1 ? "sendMessage" : "sendDocument"}`);
    if (count === 1) {
      const body = JSON.parse(init.body as string);
      assert.equal(body.chat_id, target.destination); assert.equal(body.text, "hello");
      assert.equal(body.allow_paid_broadcast, false); assert.equal(body.parse_mode, undefined);
      assert.deepEqual(body.link_preview_options, { is_disabled: true });
    } else {
      assert.ok(init.body instanceof FormData); assert.equal(init.headers, undefined);
      assert.equal(init.body.get("chat_id"), target.destination); assert.equal(init.body.get("allow_paid_broadcast"), "false");
      const file = init.body.get("document") as File;
      assert.equal(file.name, "receipt.bin"); assert.equal(file.type, "application/octet-stream");
      assert.equal(file.size, TELEGRAM_LIMITS.fileBytes);
      assert.deepEqual(new Uint8Array(await file.arrayBuffer()), new Uint8Array(TELEGRAM_LIMITS.fileBytes).fill(97));
    }
    return json(accepted(count === 2));
  });
  assert.deepEqual(await api.sendText("hello"), { kind: "accepted", messageId: 42 });
  assert.deepEqual(await api.sendDocument(new Uint8Array(TELEGRAM_LIMITS.fileBytes).fill(97), "Order synthetic"), { kind: "accepted", messageId: 42, fileId: "synthetic_file_id" });
  assert.equal(count, 2, "no download-back, decoder, OCR, automatic retry or content inspection");
});

test("Telegram rejects invalid binding/payload before network, while file content is deliberately opaque", async () => {
  let calls = 0; const fake: TelegramFetch = async () => { calls++; return json(accepted(true)); };
  for (const bad of ["", "https://evil.test/", "123"] ) assert.throws(() => createTelegramSender({ ...config, botToken: bad }, fake));
  for (const bad of ["1", "@public", "-0", "-9999999999999999"]) assert.throws(() => createTelegramSender({ ...config, chatId: bad }, fake));
  const api = sender(fake);
  for (const bad of ["", "x".repeat(4097), "invalid\u0000"]) await assert.rejects(() => api.sendText(bad));
  for (const file of [new Uint8Array(), new Uint8Array(TELEGRAM_LIMITS.fileBytes + 1)]) await assert.rejects(() => api.sendDocument(file, "caption"));
  await assert.rejects(() => api.sendDocument(new Uint8Array([1]), "x".repeat(1025)));
  assert.equal(calls, 0);
  assert.equal((await api.sendDocument(new TextEncoder().encode("not an image"), "receipt")).kind, "accepted");
});

test("Telegram wrong chat, zero/missing message, wrong result and malformed/HTTP errors remain unknown", async () => {
  const invalid = [accepted(true, { chat: { id: -1 } }), accepted(true, { message_id: 0 }), accepted(true, { message_id: undefined }),
    accepted(false), accepted(true, { document: { file_id: "" } }), { ok: true }, { ok: 1, result: accepted(true).result }, [], { ok: false, error_code: 500 }];
  for (const body of invalid) assert.deepEqual(await sender(async () => json(body)).sendDocument(new Uint8Array([1]), "caption"), { kind: "unknown" });
  assert.deepEqual(await sender(async () => json(accepted(true), 500)).sendDocument(new Uint8Array([1]), "caption"), { kind: "unknown" });
  assert.deepEqual(await sender(async () => new Response("not json")).sendText("hello"), { kind: "unknown" });
  assert.deepEqual(await sender(async () => json(accepted(true))).sendText("hello"), { kind: "unknown" });
  assert.deepEqual(await sender(async () => json({ ok: false, error_code: 400 }, 503)).sendText("hello"), { kind: "unknown" });
  assert.deepEqual(await sender(async () => { throw new Error(`secret ${config.botToken}`); }).sendText("hello"), { kind: "unknown" });
});

test("Telegram explicit refusal, group migration and valid rate-limit delay are safe structured outcomes", async () => {
  for (const code of [401, 403]) assert.deepEqual(await sender(async () => json({ ok: false, error_code: code, description: config.botToken })).sendText("hello"), { kind: "rejected", reason: "permission" });
  assert.deepEqual(await sender(async () => json({ ok: false, error_code: 400 })).sendText("hello"), { kind: "rejected", reason: "request" });
  assert.deepEqual(await sender(async () => json({ ok: false, error_code: 400, parameters: { migrate_to_chat_id: -100999 } })).sendText("hello"), { kind: "rejected", reason: "migration" });
  assert.deepEqual(await sender(async () => json({ ok: false, error_code: 429, parameters: { retry_after: 90 } }, 429)).sendText("hello"), { kind: "rejected", reason: "rate_limit", retryAfterSeconds: 90 });
  for (const retry_after of [-1, 0, 1.5, "30", 86401]) assert.deepEqual(await sender(async () => json({ ok: false, error_code: 429, parameters: { retry_after } })).sendText("hello"), { kind: "unknown" });
});

test("Telegram bounded response reader cancels oversized declared/streamed bodies and stalled reads", async () => {
  let cancelled = 0;
  const big = () => new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(TELEGRAM_LIMITS.responseBytes + 1)); }, cancel() { cancelled++; } });
  const started = Date.now();
  assert.deepEqual(await sender(async () => new Response(big())).sendText("hello"), { kind: "unknown" });
  assert.ok(Date.now() - started < 500, "oversize must stop at byte ceiling, not wait for send deadline");
  assert.equal(cancelled, 1);
  assert.deepEqual(await sender(async () => new Response(big(), { headers: { "Content-Length": "999999" } })).sendText("hello"), { kind: "unknown" });
  assert.equal(cancelled, 2);
  assert.deepEqual(await sender(async () => new Response(new ReadableStream()), 10).sendText("hello"), { kind: "unknown" });
});

test("Telegram deadline and caller cancellation bound even non-cooperative fetch, with no leaked cause", async () => {
  const began = Date.now();
  assert.deepEqual(await sender(async () => new Promise<Response>(() => {}), 10).sendText("hello"), { kind: "unknown" });
  assert.ok(Date.now() - began < 1000);
  const controller = new AbortController(); controller.abort(); let calls = 0;
  assert.deepEqual(await sender(async () => { calls++; return json(accepted()); }).sendText("hello", controller.signal), { kind: "unknown" });
  assert.equal(calls, 0);
});

function orderSnapshot(): P5OrderDetail {
  return { id: "10000000-0000-7000-8000-000000000001", reference: "RF-ORDER-SYNTHETIC", status: "new", paymentMethod: "instapay", paymentState: "awaiting_proof",
    totalPiastres: 300000, subtotalPiastres: 200000, deliveryFeePiastres: 100000, revision: 0, createdAt: new Date(P5_NOW).toISOString(), catalogVersion: "historic-v1",
    allowedActions: [], eventHistoryTruncated: false, events: [],
    contact: { name: "Synthetic <b>name</b>", primaryMobile: "+201012345678", email: "synthetic@example.test", spareMobiles: ["+201112345678"] },
    delivery: { governorateCity: "Cairo", district: "Synthetic", address: "synthetic address", notes: "Line 1\nLine 2" },
    lines: [{ productId: "bed", productLabel: "Historic bed", variantId: "king", variantLabel: "King", unitPricePiastres: 100000, quantity: 2 }] };
}
const notice = (order = orderSnapshot()) => ({ order, eventId: "synthetic_event", event: "order_requested" as const,
  occurredAt: new Date(P5_NOW).toISOString(), transferCode: "RF-TRANSFER-SYNTHETIC", dashboardOrigin: target.dashboardOrigin });

test("Telegram formatter keeps every business field and historic integer amount but excludes non-allowlisted secrets", () => {
  const order = Object.assign(orderSnapshot(), { uploadCapability: "NEVER_UPLOAD_CAPABILITY", privateFileUrl: "NEVER_PRIVATE_FILE", actorToken: "NEVER_ACTOR_TOKEN" });
  const content = formatTelegramOrder(notice(order)).join("\n");
  for (const field of ["RF-ORDER-SYNTHETIC", "RF-TRANSFER-SYNTHETIC", "Historic bed", "king", "King", "Quantity: 2", "1000.00 EGP", "2000.00 EGP", "3000.00 EGP",
    "historic-v1", "+201012345678", "+201112345678", "synthetic@example.test", "Cairo", "Synthetic", "synthetic address", "Line 1\\nLine 2", "awaiting_proof", "UTC", `${target.dashboardOrigin}/dashboard.html`]) assert.ok(content.includes(field), field);
  assert.doesNotMatch(content, /NEVER_|auto.login|api\.telegram/);
  assert.match(content, /not payment confirmation/);
  for (const origin of ["http://staff.test", "https://staff.test/path", "https://staff.test/", "https://a:b@staff.test", "https://localhost", "https://127.0.0.1"]) assert.throws(() => formatTelegramOrder({ ...notice(), dashboardOrigin: origin }));
  assert.throws(() => formatTelegramOrder(notice({ ...orderSnapshot(), totalPiastres: 1 })));
});

test("Telegram long Arabic/emoji order splits without lost characters or overflowing part headers", () => {
  const text = "عربي😀".repeat(3000); const chunks = splitTelegramText(text);
  assert.equal(chunks.join(""), text); for (const chunk of chunks) { assert.ok(chunk.length <= 4096); assert.doesNotMatch(chunk, /[\ud800-\udbff]$/u); }
  const base = orderSnapshot(); const lines = Array.from({ length: 30 }, (_, index) => ({ ...base.lines[0]!, productId: `product-${index}`, productLabel: "عربي😀".repeat(150), quantity: 2 }));
  const parts = formatTelegramOrder(notice({ ...base, lines, subtotalPiastres: 6000000, totalPiastres: 6100000 }));
  assert.ok(parts.length > 2); for (const [index, part] of parts.entries()) { assert.ok(part.length <= 4096); assert.ok(part.includes(`part ${index + 1}/${parts.length}`)); }
  assert.ok(parts.join("\n").includes("product-29"));
});

test("Telegram order transaction captures once on replay, rolls back ledger failure and snapshots each committed lifecycle event", async () => {
  const store = await fixture();
  try {
    assert.equal((await store.create()).replayed, true);
    assert.equal((await store.executor.query<{ count: string }>("SELECT count(*)::text AS count FROM telegram_delivery_parts;")).rows[0]!.count, "1");
    await store.executor.exec("CREATE FUNCTION synthetic_fail_notice() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic ledger failure'; END; $$; CREATE TRIGGER synthetic_fail_notice BEFORE INSERT ON telegram_delivery_parts FOR EACH ROW EXECUTE FUNCTION synthetic_fail_notice();");
    await assert.rejects(() => store.repository.contactOrder(store.orderId, 0, undefined, { actorId: "synthetic-staff", requestId: "synthetic-contact" }), /synthetic ledger failure/);
    assert.equal((await store.repository.getOrder(store.orderId)).status, "new");
    await store.executor.exec("DROP TRIGGER synthetic_fail_notice ON telegram_delivery_parts;");
    await store.repository.contactOrder(store.orderId, 0, undefined, { actorId: "synthetic-staff", requestId: "synthetic-contact" });
    const messages = await store.executor.query<{ content: string }>("SELECT content FROM telegram_delivery_parts ORDER BY content;");
    assert.equal(messages.rows.length, 2); assert.ok(messages.rows.some((row) => row.content.includes("order_contacted")));
    assert.ok(messages.rows.some((row) => row.content.includes('order: "new"')), "immutable event snapshot survives later changes");
  } finally { await store.database.close(); }
});

test("Telegram ledger commits per-part evidence, enforces destination pacing and preserves order payment state", async () => {
  const store = await fixture();
  try {
    const part = await store.ledger.claim(target.destination, store.eventId); assert.ok(part);
    assert.equal(await store.ledger.claim(target.destination, store.eventId), undefined);
    assert.equal(await store.ledger.finish(part, { kind: "accepted", messageId: 42 }), true);
    assert.equal(await store.ledger.finish(part, { kind: "accepted", messageId: 42 }), false);
    assert.deepEqual(await store.ledger.status(store.eventId, target.destination), { state: "accepted", parts: 1, accepted: 1 });
    assert.equal((await store.repository.getOrder(store.orderId)).paymentState, "pay_on_delivery");
    await assert.rejects(() => store.executor.query("UPDATE telegram_delivery_parts SET content = 'forged';"), /immutable/);
    await assert.rejects(() => store.executor.query("UPDATE telegram_delivery_parts SET state = 'unknown', message_id = NULL;"), /immutable/);
  } finally { await store.database.close(); }
});

test("Telegram leases fence late acknowledgements; 429 delays all events and document bytes never enter ledger", async () => {
  const store = await fixture();
  try {
    const first = await store.ledger.claim(target.destination, store.eventId); assert.ok(first);
    store.advance(60_001);
    const second = await store.ledger.claim(target.destination, store.eventId); assert.ok(second);
    assert.equal(await store.ledger.finish(first, { kind: "accepted", messageId: 99 }), false);
    assert.equal(await store.ledger.finish(second, { kind: "rejected", reason: "rate_limit", retryAfterSeconds: 120 }), true);
    await store.repository.contactOrder(store.orderId, 0, undefined, { actorId: "synthetic-staff", requestId: "synthetic-other-event" });
    const otherEvent = (await store.executor.query<{ id: string }>("SELECT id FROM order_events WHERE event_type = 'order_contacted';")).rows[0]!.id;
    store.advance(100_000); assert.equal(await store.ledger.claim(target.destination, store.eventId), undefined);
    assert.equal(await store.ledger.claim(target.destination, otherEvent), undefined, "429 cooldown must block other events too");
    store.advance(20_001); const third = await store.ledger.claim(target.destination, store.eventId); assert.ok(third);
    assert.equal(await store.ledger.finish(third, { kind: "unknown" }), true);
    assert.equal((await store.ledger.status(store.eventId, target.destination))!.state, "unknown");
    const schema = await store.executor.query<{ column_name: string; data_type: string }>("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'telegram_delivery_parts';");
    assert.ok(schema.rows.every((row) => row.data_type !== "bytea")); assert.ok(!schema.rows.some((row) => /bytes|token|url|image|base64/u.test(row.column_name)));
  } finally { await store.database.close(); }
});

test("Telegram document parts require live bytes, partial sends resume without repeating acknowledged text", async () => {
  const store = await fixture();
  try {
    // A separate legitimate order event in the SAME transaction as its delivery parts.
    const id = "10000000-0000-7000-8000-999999999999";
    await withinTransaction(store.executor, async () => {
      await store.executor.query("INSERT INTO order_events (id, order_id, event_type, request_id) VALUES ($1,$2,'receipt_delivery','synthetic');", [id, store.orderId]);
      await store.ledger.enqueue(id, target.destination, ["full details"], "Order receipt");
    });
    let texts = 0; let documents = 0;
    const fake: TelegramSender = { destination: target.destination,
      sendText: async () => { texts++; return { kind: "accepted", messageId: 1 }; },
      sendDocument: async (bytes) => { documents++; assert.deepEqual([...bytes], [7, 8]); return { kind: "accepted", messageId: 2, fileId: "synthetic_file" }; } };
    assert.equal(await deliverTelegramPart(store.ledger, fake, target.destination, { eventId: id }), "accepted");
    store.advance();
    assert.equal(await deliverTelegramPart(store.ledger, fake, target.destination, { eventId: id }), "idle");
    assert.deepEqual(await store.ledger.status(id, target.destination), { state: "pending", parts: 2, accepted: 1 });
    assert.equal(await deliverTelegramPart(store.ledger, fake, target.destination, { eventId: id, bytes: new Uint8Array([7, 8]) }), "accepted");
    store.advance();
    assert.equal(await deliverTelegramPart(store.ledger, fake, target.destination, { eventId: id, bytes: new Uint8Array([7, 8]) }), "idle");
    assert.equal(texts, 1); assert.equal(documents, 1);
    assert.deepEqual(await store.ledger.status(id, target.destination), { state: "accepted", parts: 2, accepted: 2 });
    await assert.rejects(() => deliverTelegramPart(store.ledger, { ...fake, destination: "-1" }, target.destination), /destination mismatch/);
  } finally { await store.database.close(); }
});

test("Telegram unknown/error sends are bounded by five attempts and crash recovery never fabricates success", async () => {
  const store = await fixture();
  try {
    const fake: TelegramSender = { destination: target.destination, sendText: async () => { throw new Error(config.botToken); }, sendDocument: async () => ({ kind: "unknown" }) };
    for (let index = 0; index < 5; index++) {
      assert.equal(await deliverTelegramPart(store.ledger, fake, target.destination, { eventId: store.eventId }), "incomplete"); store.advance(61_000);
    }
    assert.equal((await store.ledger.status(store.eventId, target.destination))!.state, "dead", "fifth completed attempt is already terminal");
    assert.equal(await deliverTelegramPart(store.ledger, fake, target.destination, { eventId: store.eventId }), "idle");
    assert.equal((await store.ledger.status(store.eventId, target.destination))!.state, "dead");
    const stored = JSON.stringify((await store.executor.query("SELECT * FROM telegram_delivery_parts;")).rows);
    assert.ok(!stored.includes(config.botToken)); assert.ok(!stored.includes("api.telegram"));
  } finally { await store.database.close(); }
});

test("Telegram conflicting replay cannot rewrite payload, append parts or survive a rolled-back transaction", async () => {
  const store = await fixture();
  try {
    const before = (await store.executor.query<{ content: string }>("SELECT content FROM telegram_delivery_parts;")).rows[0]!.content;
    await assert.rejects(() => withinTransaction(store.executor, () => store.ledger.enqueue(store.eventId, target.destination, ["forged content", "extra part"])), /payload conflict/);
    await assert.rejects(() => withinTransaction(store.executor, () => store.ledger.enqueue(store.eventId, target.destination, ["forged content"])), /payload conflict/);
    await assert.rejects(() => withinTransaction(store.executor, () => store.ledger.enqueue(store.eventId, target.destination, [before, "extra part"])), /payload conflict/);
    const after = await store.executor.query<{ content: string }>("SELECT content FROM telegram_delivery_parts;");
    assert.deepEqual(after.rows, [{ content: before }]);
    await assert.rejects(() => store.ledger.enqueue(store.eventId, target.destination, [""]));
    await assert.rejects(() => store.ledger.enqueue(store.eventId, target.destination, ["x".repeat(4097)]));
    await assert.rejects(() => store.ledger.enqueue(store.eventId, target.destination, [before], "x".repeat(1025)));
  } finally { await store.database.close(); }
});

test("Telegram atomic candidate/destination claim admits only one concurrent sender and recovers final crashed lease", async () => {
  const store = await fixture();
  try {
    const other = new TelegramDeliveryLedger(store.executor, () => P5_NOW);
    const results = await Promise.all([store.ledger.claim(target.destination, store.eventId), other.claim(target.destination, store.eventId)]);
    assert.equal(results.filter(Boolean).length, 1);
    store.advance(61_000);
    for (let index = 1; index < 5; index++) {
      const part = await store.ledger.claim(target.destination, store.eventId); assert.ok(part); store.advance(61_000);
    }
    assert.equal(await store.ledger.claim(target.destination, store.eventId), undefined);
    assert.equal((await store.ledger.status(store.eventId, target.destination))!.state, "dead");
  } finally { await store.database.close(); }
});

test("Telegram SQL constraints and app grants reject incomplete acknowledgements, unbounded parts and payload edits", async () => {
  const store = await fixture();
  try {
    const invalidRows = [
      ["text", "", "pending", 0, null, null, null, null],
      ["text", "x", "accepted", 1, null, null, null, null],
      ["text", "x", "pending", 0, null, null, 12, null],
      ["document", "x", "accepted", 1, null, null, 12, null],
      ["document", "x".repeat(1025), "pending", 0, null, null, null, null],
      ["text", "x", "sending", 1, crypto.randomUUID(), null, null, null],
      ["text", "x", "pending", 6, null, null, null, null],
    ];
    for (const values of invalidRows) {
      await assert.rejects(() => store.executor.query(`INSERT INTO telegram_delivery_parts
        (event_id,destination,part,due_at,kind,content,state,attempts,lease_id,lease_until,message_id,file_id)
        VALUES ($1,$2,1,CURRENT_TIMESTAMP,$3,$4,$5,$6,$7,$8,$9,$10);`, [store.eventId, target.destination, ...values]), /check constraint/);
    }
    await store.executor.exec("SET ROLE rf_app;");
    await assert.rejects(() => store.executor.query("UPDATE telegram_delivery_parts SET content = 'forged';"), /permission denied/);
    await store.executor.exec("RESET ROLE;");
  } finally { await store.executor.exec("RESET ROLE;"); await store.database.close(); }
});

test("Telegram provider acceptance without DB acknowledgement cannot return successful delivery", async () => {
  const store = await fixture();
  try {
    let sends = 0;
    const failing = new TelegramDeliveryLedger({ ...store.executor, query: async (statement, values) => {
      if (statement.startsWith("WITH finished")) throw new Error("synthetic lost acknowledgement");
      return store.executor.query(statement, values);
    } }, () => P5_NOW);
    const fake: TelegramSender = { destination: target.destination, sendText: async () => { sends++; return { kind: "accepted", messageId: 42 }; }, sendDocument: async () => ({ kind: "unknown" }) };
    await assert.rejects(() => deliverTelegramPart(failing, fake, target.destination, { eventId: store.eventId }), /synthetic lost acknowledgement/);
    assert.equal(sends, 1);
    assert.deepEqual(await store.ledger.status(store.eventId, target.destination), { state: "sending", parts: 1, accepted: 0 });
    await store.executor.query("DELETE FROM telegram_delivery_parts WHERE event_id = $1;", [store.eventId]);
    await assert.rejects(() => store.ledger.status(store.eventId, target.destination), /Incomplete delivery ledger/);
  } finally { await store.database.close(); }
});


test("Telegram InstaPay event includes actual immutable transfer code, never implies receipt or paid", async () => {
  const store = await fixture("instapay");
  try {
    const attempt = (await store.executor.query<{ manual_reference: string }>("SELECT manual_reference FROM payment_attempts;")).rows[0]!;
    const content = (await store.executor.query<{ content: string }>("SELECT content FROM telegram_delivery_parts;")).rows[0]!.content;
    assert.ok(content.includes(attempt.manual_reference)); assert.ok(content.includes('"awaiting_proof"'));
    assert.equal((await store.executor.query("SELECT id FROM proof_objects;")).rows.length, 0);
    await store.repository.contactOrder(store.orderId, 0, undefined, { actorId: "synthetic-staff", requestId: "contact" });
    await assert.rejects(() => store.repository.confirmOrder(store.orderId, 1, undefined, { actorId: "synthetic-staff", requestId: "confirm" }), /invalid_transition/);
    assert.equal((await store.repository.getOrder(store.orderId)).paymentState, "awaiting_proof");
  } finally { await store.database.close(); }
});

test("Telegram COD collection and lifecycle events capture committed state without merging payment and fulfilment", async () => {
  const store = await fixture();
  try {
    const context = { actorId: "synthetic-staff", requestId: "cod-lifecycle" };
    await store.repository.contactOrder(store.orderId, 0, undefined, context);
    await store.repository.confirmOrder(store.orderId, 1, undefined, context);
    await store.repository.confirmCodCollection(store.orderId, 2, undefined, context);
    assert.equal((await store.repository.getOrder(store.orderId)).status, "confirmed");
    await store.repository.completeOrder(store.orderId, 3, undefined, context);
    const parts = (await store.executor.query<{ content: string }>("SELECT content FROM telegram_delivery_parts;")).rows;
    assert.equal(parts.length, 5); assert.ok(parts.some((part) => part.content.includes("cod_collected") && part.content.includes('"paid"')));
    assert.ok(parts.some((part) => part.content.includes("order_completed")));
    await assert.rejects(() => store.repository.confirmCodCollection(store.orderId, 4, undefined, context), /invalid_transition/);
    assert.equal((await store.executor.query("SELECT event_id FROM telegram_delivery_parts;")).rows.length, 5);
  } finally { await store.database.close(); }
});
