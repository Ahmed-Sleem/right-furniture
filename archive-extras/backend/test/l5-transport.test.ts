import assert from "node:assert/strict";
import test from "node:test";
import { AdminConnectionError, AdminJsonTransport, ADMIN_JSON_RESPONSE_LIMIT, type AdminFetch } from "../src/admin/json-transport.js";
import { AdminSession } from "../src/admin/session.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER, isAdminCsrfToken, readAdminCsrfCookie } from "../src/security/admin-contract.js";
import { p8AdminCommandRequest } from "../src/workspace/p8-admin-client.js";
import type { P8HttpRequest } from "../src/workspace/p8-contract.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";

const requestId = "rf_synthetic_l5_transport_0001";
const csrf = "synthetic-l5-csrf-token-0000000001";
const id = "00000000-0000-4000-8000-000000000001";
const read: P8HttpRequest = { method: "GET", path: "/api/v1/admin/orders", headers: {} };
const command = { kind: "order_contact", orderId: id, expectedRevision: 0 } as const;
const write = () => p8AdminCommandRequest(command, { csrfToken: csrf });
const cookie = (token = csrf) => `${ADMIN_CSRF_COOKIE}=${token}`;
function envelope(value: unknown = { data: [], request_id: requestId }, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json; charset=UTF-8", "Cache-Control": "private, no-store", ...headers } });
}
const bootstrap = () => envelope({ data: { actor: { id: "staff-synthetic", capability: "staff" }, csrf_cookie: "issued" }, request_id: requestId });
function failure(kind: string) { return (error: unknown) => error instanceof AdminConnectionError && error.kind === kind && !error.message.includes("SECRET"); }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }

// These are native Fetch/stream tests and composed synthetic HTTP tests, not a browser/deployment rehearsal.
test("L5 native JSON request policy and envelopes preserve safe data/cursor without retry or browser-crafted authority", async () => {
  let calls = 0;
  const transport = new AdminJsonTransport({ fetcher: async (path, init) => {
    calls++; assert.equal(path, init.method === "POST" ? write().path : read.path); assert.equal(init.credentials, "same-origin"); assert.equal(init.mode, "same-origin");
    assert.equal(init.cache, "no-store"); assert.equal(init.redirect, "error"); assert.equal(init.referrerPolicy, "no-referrer");
    const headers = new Headers(init.headers);
    assert.equal(headers.get("Accept"), "application/json"); assert.equal(headers.get("Cache-Control"), "no-store");
    assert.equal(headers.has("Cookie"), false); assert.equal(headers.has("Cf-Access-Jwt-Assertion"), false);
    assert.ok(init.signal instanceof AbortSignal);
    if (init.method === "POST") { assert.equal(headers.get(ADMIN_CSRF_HEADER), csrf); assert.deepEqual(JSON.parse(init.body as string), { expected_revision: 0 }); }
    return envelope({ data: [{ id }], next_cursor: "a".repeat(768), request_id: requestId });
  } });
  assert.deepEqual(await transport.send(read), { status: 200, data: [{ id }], nextCursor: "a".repeat(768) });
  await transport.send(write()); assert.equal(calls, 2); transport.close();
});

test("L5 rejects non-admin paths, authority headers, binary resources, malformed/oversized writes before fetch", async () => {
  let calls = 0;
  const transport = new AdminJsonTransport({ fetcher: async () => { calls++; return envelope(); } });
  for (const path of ["https://admin.synthetic.test/api/v1/admin/orders", "//evil.test/api/v1/admin/orders", "/api/v1/public/orders", "/api/v1/admin/../orders", "/api/v1/admin/orders#fragment", `/api/v1/admin/instapay/attempts/${id}/proof`, "/api/v1/admin/newsletter-subscribers/export.csv"]) {
    await assert.rejects(transport.send({ ...read, path }), failure("invalid_request"));
  }
  for (const headers of [{ Authorization: "SECRET" }, { Cookie: cookie() }, { "Cf-Access-Jwt-Assertion": "SECRET" }, { Origin: "https://evil.test" }, { Accept: "text/csv" }, { "Content-Type": "application/json" }, { [ADMIN_CSRF_HEADER]: csrf }]) {
    await assert.rejects(transport.send({ ...read, headers }), failure("invalid_request"));
  }
  for (const input of [{ ...read, body: {} }, { ...write(), body: new FormData() }, { ...write(), headers: {} }, { ...write(), body: { note: "x".repeat(16384) } }, { ...write(), headers: { "Content-Type": "application/json", [ADMIN_CSRF_HEADER]: "x".repeat(31) } }]) await assert.rejects(transport.send(input), failure("invalid_request"));
  const circular: Record<string, unknown> = {}; circular.self = circular;
  await assert.rejects(transport.send({ ...write(), body: circular }), failure("invalid_request"));
  assert.equal(calls, 0); transport.close();
});

test("L5 accepts only bounded JSON no-store envelopes and strips arbitrary errors", async () => {
  const invalid = [
    () => new Response("SECRET login", { headers: { "Content-Type": "text/html" } }),
    () => envelope(undefined, 200, { "Cache-Control": "private" }),
    () => envelope(undefined, 200, { "Content-Type": "text/plain" }),
    () => new Response("{SECRET", { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }),
    () => envelope({ data: [], request_id: "SECRET" }), () => envelope({ request_id: requestId }),
    () => envelope({ data: [], error: {}, request_id: requestId }),
    () => envelope({ data: [], request_id: requestId, next_cursor: "SECRET/../../" }),
    () => envelope({ data: [], request_id: requestId, next_cursor: "x".repeat(769) }),
    () => envelope({ error: { code: "SECRET", request_id: requestId } }, 500),
    () => envelope({ error: { code: "internal_error", request_id: "SECRET" } }, 500),
    () => new Response(null, { status: 302, headers: { Location: "https://evil.test" } }),
  ];
  for (const response of invalid) {
    const transport = new AdminJsonTransport({ fetcher: async () => response() });
    await assert.rejects(transport.send(read), failure("invalid_response")); transport.close();
  }
  const transport = new AdminJsonTransport({ fetcher: async () => envelope({ error: { code: "conflict", request_id: requestId, message: "SECRET database SQL/PII" } }, 409) });
  assert.deepEqual(await transport.send(write()), { status: 409, problem: { code: "conflict", requestId } }); transport.close();
});

test("L5 bounds decoded bytes and Content-Length, cancels rejected bodies and validates UTF8", async () => {
  let cancelled = 0;
  for (const length of [String(ADMIN_JSON_RESPONSE_LIMIT + 1), "-1", "SECRET"]) {
    const body = new ReadableStream<Uint8Array>({ cancel() { cancelled++; } });
    const transport = new AdminJsonTransport({ fetcher: async () => new Response(body, { headers: { "Content-Length": length, "Content-Type": "application/json", "Cache-Control": "no-store" } }) });
    await assert.rejects(transport.send(read), failure("too_large")); transport.close();
  }
  assert.equal(cancelled, 3);
  let fragments = 0;
  const transport = new AdminJsonTransport({ fetcher: async () => new Response(new ReadableStream<Uint8Array>({
    pull(controller) { fragments++; controller.enqueue(new Uint8Array(65536)); }, cancel() { cancelled++; },
  }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Content-Length": "1" } }) });
  await assert.rejects(transport.send(read), failure("too_large")); assert.equal(cancelled, 4); assert.ok(fragments < 20); transport.close();
  // A compressed wire length need not equal the decoded JSON byte count.
  const compressed = new AdminJsonTransport({ fetcher: async () => envelope(undefined, 200, { "Content-Length": "1" }) });
  assert.deepEqual(await compressed.send(read), { status: 200, data: [] }); compressed.close();
  const utf8 = new AdminJsonTransport({ fetcher: async () => new Response(new Uint8Array([...new TextEncoder().encode('{"data":"'), 255, ...new TextEncoder().encode('","request_id":"' + requestId + '"}')]), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }) });
  await assert.rejects(utf8.send(read), failure("invalid_response")); utf8.close();
});

test("L5 accepts exact decoded byte ceiling, releases stream locks and rejects opaque/followed redirects", async () => {
  const frame = JSON.stringify({ data: "", request_id: requestId });
  const text = JSON.stringify({ data: "x".repeat(ADMIN_JSON_RESPONSE_LIMIT - new TextEncoder().encode(frame).length), request_id: requestId });
  const bytes = new TextEncoder().encode(text); assert.equal(bytes.length, ADMIN_JSON_RESPONSE_LIMIT);
  let offset = 0;
  const body = new ReadableStream<Uint8Array>({ pull(controller) {
    if (offset === bytes.length) { controller.close(); return; }
    controller.enqueue(bytes.subarray(offset, offset + 1000)); offset = Math.min(bytes.length, offset + 1000);
  } });
  const transport = new AdminJsonTransport({ fetcher: async () => new Response(body, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }) });
  assert.equal(((await transport.send(read)).data as string).length, ADMIN_JSON_RESPONSE_LIMIT - frame.length);
  assert.equal(body.locked, false); transport.close();
  for (const properties of [{ redirected: true }, { type: "opaque" }, { type: "opaqueredirect" }]) {
    const response = envelope();
    for (const [name, value] of Object.entries(properties)) Object.defineProperty(response, name, { value });
    const transport = new AdminJsonTransport({ fetcher: async () => response });
    await assert.rejects(transport.send(read), failure("invalid_response")); transport.close();
  }
});

test("L5 denies HTML Access responses without reading them or exposing bodies", async () => {
  for (const status of [401, 403]) {
    let cancelled = false;
    const transport = new AdminJsonTransport({ fetcher: async () => new Response(new ReadableStream({ cancel() { cancelled = true; } }), { status, headers: { "Content-Type": "text/html", "X-Request-ID": requestId } }) });
    assert.deepEqual(await transport.send(read), { status, problem: { code: "unauthorized", requestId } }); assert.ok(cancelled); transport.close();
  }
});

test("L5 caps active work, aborts on close and discards late fetch completions", async () => {
  const pending = deferred<Response>(); let calls = 0; const signals: AbortSignal[] = [];
  const transport = new AdminJsonTransport({ fetcher: async (_path, init) => { calls++; signals.push(init.signal as AbortSignal); return await pending.promise; } });
  const active = Array.from({ length: 4 }, () => transport.send(read));
  await assert.rejects(transport.send(read), failure("busy")); assert.equal(calls, 4);
  transport.close();
  for (const promise of active) await assert.rejects(promise, failure("closed"));
  assert.ok(signals.every((signal) => signal.aborted));
  await assert.rejects(transport.send(read), failure("closed"));
  let cancelled = false;
  pending.resolve(new Response(new ReadableStream({ cancel() { cancelled = true; } })));
  await new Promise((resolve) => setImmediate(resolve)); assert.ok(cancelled);
});

test("L5 timeouts span fetch and streaming body; neither failed writes nor network errors retry", async () => {
  let calls = 0; let signal: AbortSignal | undefined;
  const transport = new AdminJsonTransport({ timeoutMs: 10, fetcher: async (_path, init) => { calls++; signal = init.signal as AbortSignal; return await new Promise<Response>(() => undefined); } });
  await assert.rejects(transport.send(write()), failure("timeout")); assert.equal(calls, 1); assert.ok(signal?.aborted); transport.close();
  let cancelled = false;
  const streaming = new AdminJsonTransport({ timeoutMs: 10, fetcher: async () => new Response(new ReadableStream({ cancel() { cancelled = true; } }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }) });
  await assert.rejects(streaming.send(read), failure("timeout")); assert.ok(cancelled); streaming.close();
  const network = new AdminJsonTransport({ fetcher: async () => { calls++; throw new Error("SECRET upstream response"); } });
  await assert.rejects(network.send(write()), failure("network")); assert.equal(calls, 2); network.close();
  for (const timeoutMs of [0, 60001, NaN]) assert.throws(() => new AdminJsonTransport({ timeoutMs }), failure("invalid_request"));
});

test("L5 shares strict CSRF authority with P8 and reads current single cookie before every mutation", async () => {
  for (const length of [0, 24, 31, 129]) assert.equal(isAdminCsrfToken("x".repeat(length)), false);
  for (const length of [32, 128]) assert.ok(isAdminCsrfToken("x".repeat(length)));
  assert.equal(readAdminCsrfCookie(`${cookie()}; ${cookie()}`), undefined);
  assert.equal(readAdminCsrfCookie(`${cookie()}; ${cookie("x")}`), undefined);
  assert.equal(readAdminCsrfCookie(`other=1; ${cookie()}; next=2`), csrf);
  assert.equal(readAdminCsrfCookie(`${ADMIN_CSRF_COOKIE}=%41${csrf}`), undefined);
  assert.throws(() => p8AdminCommandRequest(command, { csrfToken: "x".repeat(31) }), /CSRF/);
  let cookies = cookie(); const seen: string[] = [];
  const session = new AdminSession({ readCookies: () => cookies, fetcher: async (path, init) => {
    if (path.endsWith("bootstrap")) return bootstrap();
    seen.push(new Headers(init.headers).get(ADMIN_CSRF_HEADER)!); return envelope();
  } });
  await assert.rejects(session.command(command), failure("closed"));
  assert.ok(await session.connect()); assert.equal(session.snapshot().kind, "ready");
  const snapshot = session.snapshot(); if (snapshot.kind === "ready") (snapshot.actor as { id: string }).id = "modified";
  assert.deepEqual(session.snapshot(), { kind: "ready", actor: { id: "staff-synthetic", capability: "staff" } });
  await session.command(command); cookies = cookie("x".repeat(128)); await session.command(command);
  assert.deepEqual(seen, [csrf, "x".repeat(128)]);
  cookies += `; ${cookie()}`; await assert.rejects(session.command(command), failure("invalid_request")); assert.equal(session.snapshot().kind, "error"); assert.equal(seen.length, 2); session.close();
});

test("L5 bootstrap requires genuine staff-shaped envelope plus issued readable cookie, not a client login", async () => {
  for (const data of [null, {}, { actor: { id: "staff", capability: "staff" } }, { actor: { id: "staff@example.test", capability: "staff" }, csrf_cookie: "issued" }, { actor: { id: "staff", capability: "admin" }, csrf_cookie: "issued" }]) {
    const session = new AdminSession({ fetcher: async () => envelope({ data, request_id: requestId }), readCookies: () => cookie() });
    assert.equal(await session.connect(), false); assert.equal(session.snapshot().kind, "error"); session.close();
  }
  for (const readCookies of [() => "", () => `${cookie()}; ${cookie()}`, () => { throw new Error("SECRET blocked"); }]) {
    const session = new AdminSession({ fetcher: async () => bootstrap(), readCookies }); assert.equal(await session.connect(), false); assert.equal(session.snapshot().kind, "error"); session.close();
  }
  const invalidOptions = new AdminSession({ timeoutMs: 0 });
  assert.equal(await invalidOptions.connect(), false); assert.equal(invalidOptions.snapshot().kind, "error"); invalidOptions.close();
  const session = new AdminSession({ fetcher: async () => new Response("SECRET login", { status: 403 }) });
  assert.equal(await session.connect(), false); assert.equal(session.snapshot().kind, "denied"); session.close();
});

test("L5 session preserves actionable conflict/validation, retires on denial/network and suppresses stale reconnect results", async () => {
  let status = 409; let calls = 0;
  const session = new AdminSession({ readCookies: () => cookie(), fetcher: async (path) => {
    calls++; if (path.endsWith("bootstrap")) return bootstrap();
    if (status === 0) throw new Error("SECRET");
    return envelope({ error: { code: "conflict", request_id: requestId, message: "SECRET" } }, status);
  } });
  assert.ok(await session.connect()); assert.equal((await session.command(command)).status, 409); assert.equal(session.snapshot().kind, "ready");
  status = 422; assert.equal((await session.command(command)).status, 422); assert.equal(session.snapshot().kind, "ready");
  status = 403; assert.equal((await session.read({ kind: "orders" })).status, 403); assert.equal(session.snapshot().kind, "denied");
  await assert.rejects(session.read({ kind: "orders" }), failure("closed")); assert.equal(calls, 4);
  assert.ok(await session.connect()); status = 0; await assert.rejects(session.command(command), failure("network")); assert.equal(session.snapshot().kind, "error"); session.close();
  const late = deferred<Response>(); let bootstraps = 0;
  const race = new AdminSession({ readCookies: () => cookie(), fetcher: async () => ++bootstraps === 1 ? await late.promise : bootstrap() });
  const first = race.connect(); assert.equal(race.snapshot().kind, "connecting"); assert.ok(await race.connect());
  late.resolve(envelope({ data: { actor: { id: "old-staff", capability: "staff" }, csrf_cookie: "issued" }, request_id: requestId }));
  assert.equal(await first, false); assert.deepEqual(race.snapshot(), { kind: "ready", actor: { id: "staff-synthetic", capability: "staff" } }); race.close();
});

test("L5 denial/close aborts sibling reads and pending writes without replay or stale state resurrection", async () => {
  let calls = 0; let signal: AbortSignal | undefined;
  const late = deferred<Response>();
  const session = new AdminSession({ readCookies: () => cookie(), fetcher: async (path, init) => {
    calls++; if (path.endsWith("bootstrap")) return bootstrap();
    if (init.method === "POST") { signal = init.signal as AbortSignal; return await late.promise; }
    return new Response("SECRET login", { status: 401 });
  } });
  assert.ok(await session.connect());
  const pending = session.command(command);
  assert.equal((await session.read({ kind: "orders" })).status, 401);
  await assert.rejects(pending, failure("closed")); assert.ok(signal?.aborted);
  assert.equal(session.snapshot().kind, "denied"); assert.equal(calls, 3);
  late.resolve(envelope({ data: { sensitive: "SECRET" }, request_id: requestId }));
  await new Promise((resolve) => setImmediate(resolve)); assert.equal(session.snapshot().kind, "denied"); session.close();
  const stalled = new AdminSession({ fetcher: async () => await new Promise<Response>(() => undefined) });
  const connect = stalled.connect(); stalled.close(); assert.equal(await connect, false); assert.equal(stalled.snapshot().kind, "closed");
});

test("L5 real transport/session composes signed Access, P3 bootstrap and P5 reads/CSRF/revision without browser authority", async () => {
  const access = await createSyntheticAccessFixture(); let serverCsrf = csrf;
  const fixture = await createL4HttpFixture({ assertionVerifier: access.verifier, csrfTokenFactory: () => serverCsrf });
  let assertion = await access.issueAssertion(); let cookies = ""; let wireCalls = 0; let mismatchedCookie = false;
  const fetcher: AdminFetch = async (path, init) => {
    wireCalls++;
    const headers = new Headers(init.headers);
    assert.equal(headers.has("Cookie"), false); assert.equal(headers.has("Cf-Access-Jwt-Assertion"), false);
    // Simulate browser cookies/Origin/Fetch-Metadata and edge assertion outside client code.
    headers.set("Host", TEST_ADMIN_SECURITY_INPUT.expectedAdminHost); headers.set("Cf-Access-Jwt-Assertion", assertion);
    if (cookies) headers.set("Cookie", mismatchedCookie ? cookie("y".repeat(32)) : cookies);
    if (init.method === "POST") { headers.set("Origin", `https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`); headers.set("Sec-Fetch-Site", "same-origin"); }
    const response = await fixture.handler(new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}${path}`, { ...init, headers }));
    const issued = response.headers.get("Set-Cookie"); if (issued) cookies = issued.split(";", 1)[0]!;
    return response;
  };
  const session = new AdminSession({ fetcher, readCookies: () => cookies });
  try {
    const order = await fixture.order("cod"); assert.equal(order.response.status, 201);
    assert.ok(await session.connect()); assert.equal(cookies, cookie());
    assert.deepEqual((await session.read({ kind: "instapay_attempts" })).data, []);
    assert.equal(fixture.calls.get, 0);
    const list = await session.read({ kind: "orders" }); assert.equal(list.status, 200);
    const row = (list.data as { orders: { id: string; revision: number }[] }).orders[0]!;
    assert.equal((await session.command({ ...command, orderId: row.id, expectedRevision: row.revision })).status, 200);
    assert.equal((await session.command({ ...command, orderId: row.id, expectedRevision: row.revision })).status, 409);
    // Another bootstrap rotates the actual server cookie, then the command must read it afresh.
    serverCsrf = "x".repeat(32); await fetcher("/api/v1/admin/bootstrap", { method: "GET" });
    assert.equal((await session.command({ kind: "order_confirm", orderId: row.id, expectedRevision: row.revision + 1 })).status, 200);
    const beforeMismatch = await fixture.state(); const beforeCalls = wireCalls;
    mismatchedCookie = true;
    assert.equal((await session.command({ kind: "order_complete", orderId: row.id, expectedRevision: row.revision + 2 })).status, 403);
    assert.equal(session.snapshot().kind, "denied"); assert.equal(wireCalls, beforeCalls + 1);
    assert.deepEqual(await fixture.state(), beforeMismatch); mismatchedCookie = false;
    assert.ok(await session.connect());
    assertion = await access.issueAssertion({ email: "outsider@example.test" });
    assert.equal((await session.read({ kind: "orders" })).status, 401); assert.equal(session.snapshot().kind, "denied");
    const before = wireCalls; await assert.rejects(session.command(command), failure("closed")); assert.equal(wireCalls, before);
    assert.equal(await session.connect(), false); assert.equal(session.snapshot().kind, "denied");
  } finally { session.close(); await fixture.database.close(); }
});
