import assert from "node:assert/strict";
import test from "node:test";
import { createR2PrivateObjectStore, createTurnstileSiteverifyAdapter, SITEVERIFY_RESPONSE_LIMIT, WORKER_UPSTREAM_TIMEOUT_MS, type WorkerFetch } from "../src/adapters/worker-production.js";
import { P6_MAX_PROOF_BYTES } from "../src/workflows/p6-image.js";
import type { WorkerPrivateObjectBinding } from "../src/worker-configuration.js";

const realTimeout = setTimeout;
const realClearTimeout = clearTimeout;
async function watchdog<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise, new Promise<never>((_resolve, reject) => { timer = realTimeout(() => reject(new assert.AssertionError({ message: "Adapter deadline failed to settle." })), 500); })]); }
  finally { realClearTimeout(timer); }
}
const input = { token: "synthetic-token", expectedAction: "checkout_order", expectedHostname: "shop.synthetic.test" };
const failed = { success: false, action: undefined, hostname: undefined };
const success = { success: true, action: input.expectedAction, hostname: input.expectedHostname };
const verify = (fetcher: WorkerFetch) => createTurnstileSiteverifyAdapter("synthetic-secret", fetcher).verify(input);
function body(chunks: readonly Uint8Array[], cancel: () => void = () => {}, stall = false) {
  let index = 0;
  return new ReadableStream<Uint8Array>({ pull(controller) { const chunk = chunks[index++]; if (chunk !== undefined) controller.enqueue(chunk); else if (!stall) controller.close(); }, cancel }, { highWaterMark: 0 });
}
function store(get: WorkerPrivateObjectBinding["get"]) { return createR2PrivateObjectStore({ get, async put() {}, async delete() {} }); }
const object = (stream: ReadableStream<Uint8Array>, size: number, contentType = "image/png") => ({ body: stream, size, httpMetadata: { contentType } });

test("Siteverify admits bounded JSON only and preserves provider action/hostname for repository authority", async () => {
  assert.equal(SITEVERIFY_RESPONSE_LIMIT, 16 * 1024);
  assert.equal(WORKER_UPSTREAM_TIMEOUT_MS, 10_000);
  assert.deepEqual(await verify(async () => new Response(JSON.stringify(success), { headers: { "Content-Type": "Application/JSON; charset=utf-8" } })), success);
  const mismatch = { ...success, action: "other", hostname: "other.synthetic.test" };
  assert.deepEqual(await verify(async () => Response.json(mismatch)), mismatch);
  for (const value of [null, [], {}, { ...success, success: "true" }, { ...success, action: 42 }, { ...success, hostname: null }]) assert.deepEqual(await verify(async () => Response.json(value)), failed);
  assert.deepEqual(await verify(async () => { throw new Error("private upstream error"); }), failed);
  const invalidUtf8 = new Uint8Array([...new TextEncoder().encode('{"success":true,"action":"'), 0xff, ...new TextEncoder().encode('","hostname":"shop.synthetic.test"}')]);
  assert.deepEqual(await verify(async () => new Response(invalidUtf8, { headers: { "Content-Type": "application/json" } })), failed);
  assert.deepEqual(await verify(async () => new Response("{", { headers: { "Content-Type": "application/json" } })), failed);
  const exact = JSON.stringify(success).padEnd(SITEVERIFY_RESPONSE_LIMIT, " ");
  assert.deepEqual(await verify(async () => new Response(exact, { headers: { "Content-Type": "application/json" } })), success);
});

test("Siteverify cancels redirects, wrong status/type and declared/streamed overflow without consuming or retrying", async () => {
  for (const kind of ["redirected", "302", "201", "html", "length", "bad-length", "overflow", "lying-length"] as const) {
    let cancelled = false; let calls = 0;
    const result = await watchdog(verify(async (_url, init) => {
      calls++; assert.equal(init?.redirect, "error"); assert.ok(init?.signal instanceof AbortSignal);
      const headers = new Headers({ "Content-Type": kind === "html" ? "text/html" : "application/json" });
      if (kind === "length") headers.set("Content-Length", String(SITEVERIFY_RESPONSE_LIMIT + 1));
      if (kind === "bad-length") headers.set("Content-Length", "nope");
      if (kind === "lying-length") headers.set("Content-Length", "1");
      const overflowing = kind === "overflow" || kind === "lying-length";
      const chunks = [new TextEncoder().encode(JSON.stringify(success)), ...(overflowing ? [new Uint8Array(SITEVERIFY_RESPONSE_LIMIT)] : [])];
      const response = new Response(body(chunks, () => { cancelled = true; }, overflowing), { status: kind === "302" ? 302 : kind === "201" ? 201 : 200, headers });
      if (kind === "redirected") Object.defineProperty(response, "redirected", { value: true });
      return response;
    }));
    assert.deepEqual(result, failed, kind); assert.equal(calls, 1, kind); assert.equal(cancelled, true, kind);
  }
});

test("R2 streams only within P6 bounds, checks advertised size and cancels malformed/oversized objects", async () => {
  assert.equal(await store(async () => null).get("key"), undefined);
  assert.equal(await store(async () => undefined).get("key"), undefined);
  assert.deepEqual(await store(async () => object(body([new Uint8Array([1]), new Uint8Array([2, 3])]), 3)).get("key"), { bytes: new Uint8Array([1, 2, 3]), mediaType: "image/png" });
  await assert.doesNotReject(async () => { assert.equal((await store(async () => object(body([new Uint8Array(P6_MAX_PROOF_BYTES)]), P6_MAX_PROOF_BYTES)).get("key"))?.bytes.byteLength, P6_MAX_PROOF_BYTES); });
  let cancelled = false;
  assert.equal(await store(async () => object(body([], () => { cancelled = true; }, true), 1, "text/plain")).get("key"), undefined);
  assert.equal(cancelled, true);
  for (const size of [0, -1, NaN, Infinity, 1.5, P6_MAX_PROOF_BYTES + 1]) {
    cancelled = false;
    await assert.rejects(store(async () => object(body([], () => { cancelled = true; }), size)).get("key"), /unavailable/u);
    assert.equal(cancelled, true, String(size));
  }
  for (const size of [1, 3]) await assert.rejects(store(async () => object(body([new Uint8Array(2)]), size)).get("key"), /unavailable/u);
  cancelled = false;
  await assert.rejects(watchdog(store(async () => object(body([new Uint8Array(P6_MAX_PROOF_BYTES), new Uint8Array(1)], () => { cancelled = true; }, true), 1)).get("key")), { message: "The private object is unavailable." });
  assert.equal(cancelled, true);
  await assert.rejects(store(async () => { throw new Error("private upstream diagnostic"); }).get("key"), { message: "The private object is unavailable." });
  await assert.rejects(store(async () => object(new ReadableStream({ start(controller) { controller.error(new Error("synthetic read failure")); } }), 1)).get("key"));
});

test("Total adapter deadline bounds stalled fetch/get/read and cancels late bodies", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signal: AbortSignal | undefined;
  let resolveFetch!: (value: Response) => void;
  const fetching = verify(async (_url, init) => { signal = init?.signal ?? undefined; return await new Promise<Response>((resolve) => { resolveFetch = resolve; }); });
  await new Promise<void>((resolve) => setImmediate(resolve));
  t.mock.timers.tick(WORKER_UPSTREAM_TIMEOUT_MS); assert.deepEqual(await watchdog(fetching), failed); assert.equal(signal?.aborted, true);
  let cancelled = false;
  resolveFetch(new Response(body([], () => { cancelled = true; }, true)));
  await new Promise<void>((resolve) => setImmediate(resolve)); assert.equal(cancelled, true);
  let resolveGet!: (value: ReturnType<typeof object>) => void;
  const getting = store(async () => await new Promise<ReturnType<typeof object>>((resolve) => { resolveGet = resolve; })).get("key");
  const rejected = assert.rejects(getting, /unavailable/u);
  await new Promise<void>((resolve) => setImmediate(resolve));
  t.mock.timers.tick(WORKER_UPSTREAM_TIMEOUT_MS); await watchdog(rejected);
  cancelled = false; resolveGet(object(body([], () => { cancelled = true; }, true), 1));
  await new Promise<void>((resolve) => setImmediate(resolve)); assert.equal(cancelled, true);
  for (const target of ["siteverify", "r2"] as const) {
    cancelled = false;
    const stream = body([], () => { cancelled = true; }, true);
    const result = target === "siteverify" ? verify(async () => new Response(stream, { headers: { "Content-Type": "application/json" } })) : store(async () => object(stream, 1)).get("key");
    const checked = target === "r2" ? assert.rejects(result) : result.then((value) => { assert.deepEqual(value, failed); });
    await new Promise<void>((resolve) => setImmediate(resolve));
    t.mock.timers.tick(WORKER_UPSTREAM_TIMEOUT_MS); await watchdog(checked);
    assert.equal(cancelled, true, target);
  }
});
