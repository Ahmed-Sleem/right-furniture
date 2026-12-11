/** Native Fetch/stream proof tests; entirely synthetic images and identities. */
import assert from "node:assert/strict";
import test from "node:test";
import { AdminConnectionError, AdminJsonTransport } from "../src/admin/json-transport.js";
import { AdminSession } from "../src/admin/session.js";
import { ADMIN_CSRF_COOKIE } from "../src/security/admin-contract.js";
import { P6_MAX_PROOF_BYTES } from "../src/workflows/p6-image.js";
import { p8AdminPrivateProofRequest } from "../src/workspace/p8-admin-client.js";
import { p6Png, p6Jpeg, p6Webp } from "./support/p6-fixtures.js";

const id = "30000000-0000-7000-8000-000000000001";
const headers = { "Content-Type": "image/png", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "attachment; filename=private-payment-proof" };
function image(body: BodyInit | null = p6Png() as Uint8Array<ArrayBuffer>, extra: Record<string, string> = {}) { return new Response(body, { headers: { ...headers, ...extra } }); }
function problem(status: number) { return new Response(JSON.stringify({ error: { code: "not_found", request_id: "rf_synthetic_proof_000001", message: "SECRET" } }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }); }
function failure(kind: string) { return (error: unknown) => error instanceof AdminConnectionError && error.kind === kind && !error.message.includes("SECRET"); }
function deferred<T>() { let resolve!: (value: T) => void; return { promise: new Promise<T>((done) => { resolve = done; }), resolve: (value: T) => resolve(value) }; }
const bootstrap = () => new Response(JSON.stringify({ data: { actor: { id: "staff-synthetic", capability: "staff" }, csrf_cookie: "issued" }, request_id: "rf_synthetic_proof_000001" }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

test("L5 proof transport shares exact protected intent and private fetch policy; bytes never use JSON or a server URL", async () => {
  let calls = 0;
  const transport = new AdminJsonTransport({ fetcher: async (path, init) => {
    calls++; assert.equal(path, `/api/v1/admin/instapay/attempts/${id}/proof`); assert.equal(init.method, "GET");
    assert.equal(init.body, undefined); assert.equal(init.mode, "same-origin"); assert.equal(init.credentials, "same-origin"); assert.equal(init.cache, "no-store"); assert.equal(init.redirect, "error"); assert.equal(init.referrerPolicy, "no-referrer");
    assert.ok(init.signal instanceof AbortSignal); assert.deepEqual([...new Headers(init.headers)], [["accept", "image/jpeg, image/png, image/webp"], ["cache-control", "no-store"]]);
    return image();
  } });
  try {
    const result = await transport.readProof(id); assert.equal(result.status, 200); assert.ok(result.image instanceof Blob); assert.equal(result.image.type, "image/png"); assert.deepEqual(new Uint8Array(await result.image.arrayBuffer()), p6Png());
    for (const value of ["../proof", `https://evil.test/${id}`, `${id}?x=1`, "", id + "/proof"]) await assert.rejects(transport.readProof(value), failure("invalid_request"));
    await assert.rejects(transport.send({ ...p8AdminPrivateProofRequest(id), headers: {} }), failure("invalid_request")); assert.equal(calls, 1);
    for (const [bytes, mediaType] of [[p6Jpeg(), "image/jpeg"], [p6Webp(), "image/webp"]] as const) {
      const other = new AdminJsonTransport({ fetcher: async () => image(bytes as Uint8Array<ArrayBuffer>, { "Content-Type": mediaType }) });
      const result = await other.readProof(id); assert.equal(result.image!.type, mediaType); assert.equal(result.image!.size, bytes.length); other.close();
    }
  } finally { transport.close(); }
  await assert.rejects(transport.readProof(id), failure("closed"));
});

test("L5 proof transport fails closed on headers, redirects, MIME/signature/dimensions and unsafe bodies", async () => {
  let cancelled = 0;
  for (const extra of [{ "Content-Type": "image/svg+xml" }, { "Content-Type": "image/png; charset=utf-8" }, { "Cache-Control": "public,max-age=3600" }, { "X-Content-Type-Options": "" }, { "Content-Disposition": "inline; filename=SECRET" }]) {
    const transport = new AdminJsonTransport({ fetcher: async () => image(new ReadableStream({ cancel() { cancelled++; } }), extra) });
    await assert.rejects(transport.readProof(id), failure("invalid_response")); transport.close();
  }
  assert.equal(cancelled, 5);
  for (const [name, value] of [["redirected", true], ["type", "opaque"], ["type", "opaqueredirect"]] as const) {
    const response = image(); Object.defineProperty(response, name, { value }); const transport = new AdminJsonTransport({ fetcher: async () => response });
    await assert.rejects(transport.readProof(id), failure("invalid_response")); assert.equal(response.body!.locked, false); transport.close();
  }
  for (const response of [image(p6Png() as Uint8Array<ArrayBuffer>, { "Content-Type": "image/jpeg" }), image(new TextEncoder().encode("<svg>SECRET</svg>")), image(p6Png().slice(0, 24)), image(p6Png(4097, 1) as Uint8Array<ArrayBuffer>), image(p6Png(4000, 4000) as Uint8Array<ArrayBuffer>), image(null), new Response("SECRET login", { status: 302, headers: { Location: "https://evil.test" } }), new Response("SECRET", { status: 500, headers: { "Content-Type": "text/html" } })]) {
    const transport = new AdminJsonTransport({ fetcher: async () => response }); await assert.rejects(transport.readProof(id), (error: unknown) => error instanceof AdminConnectionError && !error.message.includes("SECRET")); transport.close();
  }
  for (const status of [401, 403, 404, 409, 422, 503]) {
    const transport = new AdminJsonTransport({ fetcher: async () => status === 401 || status === 403 ? new Response("SECRET login", { status }) : problem(status) });
    assert.deepEqual(await transport.readProof(id), { status }); transport.close();
  }
});

test("L5 proof transport caps streamed decoded bytes and length hints and cancels/relinquishes every rejected body", async () => {
  let cancelled = 0;
  for (const length of [String(P6_MAX_PROOF_BYTES + 1), "-1", "SECRET"]) {
    const response = image(new ReadableStream({ cancel() { cancelled++; } }), { "Content-Length": length });
    const transport = new AdminJsonTransport({ fetcher: async () => response }); await assert.rejects(transport.readProof(id), failure("too_large")); assert.equal(response.body!.locked, false); transport.close();
  }
  for (const extra of [{}, { "Content-Length": "1" }]) {
    let fragments = 0; const response = image(new ReadableStream<Uint8Array>({ pull(controller) { fragments++; controller.enqueue(new Uint8Array(65536)); }, cancel() { cancelled++; } }), extra);
    const transport = new AdminJsonTransport({ fetcher: async () => response }); await assert.rejects(transport.readProof(id), failure("too_large")); assert.ok(fragments <= 34); assert.equal(response.body!.locked, false); transport.close();
  }
  assert.equal(cancelled, 5);
  const exact = new Uint8Array(P6_MAX_PROOF_BYTES); exact.set(p6Png().slice(0, 41));
  new DataView(exact.buffer).setUint32(33, exact.length - 57); exact.set(p6Png().slice(46), exact.length - 12);
  const ceiling = new AdminJsonTransport({ fetcher: async () => image(exact, { "Content-Length": String(exact.length) }) });
  assert.equal((await ceiling.readProof(id)).image!.size, P6_MAX_PROOF_BYTES); ceiling.close();
  // A wire compression length can differ from decoded bytes; structural validation is still authoritative.
  const compressed = new AdminJsonTransport({ fetcher: async () => image(p6Png() as Uint8Array<ArrayBuffer>, { "Content-Length": "1" }) }); assert.ok((await compressed.readProof(id)).image); compressed.close();
});

test("L5 proof requests share JSON concurrency, timer and close cancellation including late fetch and stalled bodies", async () => {
  const late = deferred<Response>(); let calls = 0; let lateCancelled = 0; const signals: AbortSignal[] = [];
  const transport = new AdminJsonTransport({ fetcher: async (_path, init) => { calls++; signals.push(init.signal as AbortSignal); return await late.promise; } });
  const pending = [transport.readProof(id), transport.send({ method: "GET", path: "/api/v1/admin/orders", headers: {} }), transport.readProof(id), transport.readProof(id)];
  const caught = pending.map((promise) => assert.rejects(promise, failure("closed")));
  await assert.rejects(transport.readProof(id), failure("busy")); assert.equal(calls, 4); transport.close(); await Promise.all(caught); assert.ok(signals.every((signal) => signal.aborted));
  late.resolve(image(new ReadableStream({ cancel() { lateCancelled++; } }))); await new Promise((resolve) => setImmediate(resolve)); assert.equal(lateCancelled, 1);
  for (const mode of ["fetch", "body"] as const) {
    let cancelled = 0; let response: Response | undefined; let signal: AbortSignal | undefined;
    const transport = new AdminJsonTransport({ timeoutMs: 10, fetcher: async (_path, init) => { signal = init.signal as AbortSignal; if (mode === "fetch") return await new Promise<Response>(() => undefined); response = image(new ReadableStream({ cancel() { cancelled++; } })); return response; } });
    await assert.rejects(transport.readProof(id), failure("timeout")); assert.ok(signal!.aborted); await new Promise((resolve) => setImmediate(resolve)); if (mode === "body") { assert.equal(cancelled, 1); assert.equal(response!.body!.locked, false); } transport.close();
  }
});

test("L5 proof session denial/close/error shares retirement with sibling reads and requires explicit reconnect", async () => {
  for (const status of [401, 403, 500]) {
    let calls = 0; let siblingSignal: AbortSignal | undefined;
    const session = new AdminSession({ readCookies: () => `${ADMIN_CSRF_COOKIE}=synthetic-proof-csrf-token-0000001`, fetcher: async (path, init) => {
      calls++; if (path.endsWith("bootstrap")) return bootstrap(); if (path.endsWith("/proof")) { if (status === 500) throw new Error("SECRET backend"); return new Response("SECRET", { status }); }
      siblingSignal = init.signal as AbortSignal; return await new Promise<Response>(() => undefined);
    } });
    assert.equal(await session.connect(), true);
    const sibling = assert.rejects(session.read({ kind: "orders", limit: 20 }), failure("closed"));
    if (status === 500) await assert.rejects(session.proof(id), failure("network")); else assert.equal((await session.proof(id)).status, status);
    await sibling; assert.equal(session.snapshot().kind, status === 500 ? "error" : "denied"); assert.ok(siblingSignal!.aborted); assert.equal(calls, 3);
    await assert.rejects(session.proof(id), failure("closed")); assert.equal(calls, 3); session.close();
  }
  const late = deferred<Response>(); const session = new AdminSession({ readCookies: () => `${ADMIN_CSRF_COOKIE}=synthetic-proof-csrf-token-0000001`, fetcher: async (path) => path.endsWith("bootstrap") ? bootstrap() : await late.promise });
  assert.equal(await session.connect(), true); const pending = assert.rejects(session.proof(id), failure("closed")); session.close(); late.resolve(image()); await pending; assert.equal(session.snapshot().kind, "closed");
});
