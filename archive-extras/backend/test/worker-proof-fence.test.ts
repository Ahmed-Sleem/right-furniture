/** Real adapter + native local R2 semantics, not a product HTTP repair endpoint or cloud acceptance. */
import assert from "node:assert/strict";
import test from "node:test";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { createR2PrivateObjectStore, WORKER_UPSTREAM_TIMEOUT_MS } from "../src/adapters/worker-production.js";
import type { WorkerPrivateObjectBinding } from "../src/worker-configuration.js";

const upload = { objectKey: "proof/synthetic-create-once", bytes: new Uint8Array([1, 2, 3]), mediaType: "image/png" as const };
const realTimeout = setTimeout;
const realClearTimeout = clearTimeout;
async function settles(promise: Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { await Promise.race([promise, new Promise<never>((_, reject) => { timer = realTimeout(() => reject(new assert.AssertionError({ message: "Private write deadline did not settle." })), 500); })]); }
  finally { realClearTimeout(timer); }
}

test("private create-once/fence refuses unknown/failed writes, never mistakes a competing object or negative read for a fence", async () => {
  for (const result of [null, undefined, false, 42, "", []]) {
    const store = createR2PrivateObjectStore({ async put() { return result; }, async get() { return null; }, async delete() { assert.fail("No delete."); } });
    await assert.rejects(store.put(upload), { message: "The private object is unavailable." });
    if (result !== null) await assert.rejects(store.fenceMissing(upload.objectKey), /unavailable/);
    else assert.equal(await store.fenceMissing(upload.objectKey), false);
  }
  for (const [size, contentType, expected] of [[0, "application/x-rf-proof-fence", true], [1, "application/x-rf-proof-fence", false], [0, "text/plain", false], [3, "image/png", false]] as const) {
    let cancelled = false;
    const store = createR2PrivateObjectStore({ async put(_key, bytes, options) {
      assert.equal(options?.onlyIf?.etagDoesNotMatch, "*"); assert.equal(bytes.byteLength, 0);
      return null;
    }, async get() { return { size, httpMetadata: { contentType }, body: new ReadableStream<Uint8Array>({ cancel() { cancelled = true; } }, { highWaterMark: 0 }) }; }, async delete() { assert.fail("No delete."); } });
    assert.equal(await store.fenceMissing(upload.objectKey), expected);
    await new Promise<void>((resolve) => setImmediate(resolve)); assert.equal(cancelled, true);
  }
  const unavailable = createR2PrivateObjectStore({ async put() { throw new Error("private-provider-detail"); }, async get() { assert.fail("No get after unknown put."); }, async delete() { assert.fail("No delete."); } });
  await assert.rejects(unavailable.put(upload), { message: "The private object is unavailable." });
  await assert.rejects(unavailable.fenceMissing(upload.objectKey), { message: "The private object is unavailable." });
});

test("private put/fence and fence-recognition get have bounded waits; late recognition bodies are cancelled", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const operation of ["put", "fenceMissing"] as const) {
    let finish!: (value: object | null) => void; let reads = 0;
    const store = createR2PrivateObjectStore({ async put() { return await new Promise<object | null>((resolve) => { finish = resolve; }); }, async get() { reads++; return null; }, async delete() {} });
    const pending = operation === "put" ? store.put(upload) : store.fenceMissing(upload.objectKey);
    const rejected = assert.rejects(pending, { message: "The private object is unavailable." });
    await new Promise<void>((resolve) => setImmediate(resolve));
    t.mock.timers.tick(WORKER_UPSTREAM_TIMEOUT_MS); await settles(rejected);
    finish(operation === "fenceMissing" ? null : {}); await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(reads, 0, "timed-out fence must not start recognition I/O");
  }
  let finish!: (value: Awaited<ReturnType<WorkerPrivateObjectBinding["get"]>>) => void;
  let cancelled = false;
  const store = createR2PrivateObjectStore({ async put() { return null; }, async get() { return await new Promise((resolve) => { finish = resolve; }); }, async delete() {} });
  const pending = store.fenceMissing(upload.objectKey);
  await new Promise<void>((resolve) => setImmediate(resolve));
  const rejected = assert.rejects(pending, /unavailable/);
  t.mock.timers.tick(WORKER_UPSTREAM_TIMEOUT_MS); await settles(rejected);
  finish({ size: 0, httpMetadata: { contentType: "application/x-rf-proof-fence" }, body: new ReadableStream<Uint8Array>({ cancel() { cancelled = true; } }, { highWaterMark: 0 }) });
  await new Promise<void>((resolve) => setImmediate(resolve)); assert.equal(cancelled, true);
});

test("native workerd R2 atomically arbitrates real adapter image/fence writes and preserves the winner", async () => {
  const config = JSON.parse(await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  // A test-only caller around the unchanged adapter. No application bundle replacement or test path in src.
  const root = resolve(import.meta.dirname, "..");
  const temporary = await mkdtemp(resolve(tmpdir(), "rf-native-fence-"));
  let mf: Miniflare | undefined;
  try {
    await writeFile(resolve(temporary, "entry.ts"), `import {createR2PrivateObjectStore} from ${JSON.stringify(resolve(root, "src/adapters/worker-production.ts"))};
      export default {async fetch(request,env){const store=createR2PrivateObjectStore(env.PROOFS);const {key,operation}=await request.json();
        if(operation==='fence')return Response.json(await store.fenceMissing(key));
        if(operation==='get'){const value=await store.get(key);return Response.json(value?Array.from(value.bytes):null);}
        try{await store.put({objectKey:key,bytes:new Uint8Array([1,2,3]),mediaType:'image/png'});return Response.json(true);}catch{return Response.json(false);}}};`);
    await writeFile(resolve(temporary, "wrangler.json"), JSON.stringify({ name: "synthetic-proof-fence", main: "entry.ts", workers_dev: false, preview_urls: false,
      compatibility_date: config.compatibility_date, compatibility_flags: config.compatibility_flags }));
    // Same official offline Node-compatibility bundler as the product; no hand-written pg require shim.
    await promisify(execFile)(process.execPath, [resolve(root, "node_modules/wrangler/bin/wrangler.js"), "deploy", "--dry-run", "--config", resolve(temporary, "wrangler.json"), "--outdir", resolve(temporary, "worker")],
      { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" }, maxBuffer: 1024 * 1024 });
    mf = new Miniflare(convertV4MiniflareOptions({ modules: [{ type: "ESModule", path: "fence.js", contents: await readFile(resolve(temporary, "worker/entry.js"), "utf8") }],
      compatibilityDate: config.compatibility_date, compatibilityFlags: config.compatibility_flags, r2Buckets: ["PROOFS"] }));
    const runtime = mf;
    const call = async (operation: string, key: string) => (await runtime.dispatchFetch("https://proof.synthetic.test/", { method: "POST", body: JSON.stringify({ operation, key }) })).json();
    assert.equal(await call("put", "image-first"), true);
    assert.equal(await call("fence", "image-first"), false);
    assert.equal(await call("put", "image-first"), false);
    assert.deepEqual(await call("get", "image-first"), [1, 2, 3]);
    assert.equal(await call("fence", "fence-first"), true);
    assert.equal(await call("put", "fence-first"), false);
    assert.equal(await call("fence", "fence-first"), true, "durable fence can be recognized after a lost SQL outcome");
    assert.equal(await call("get", "fence-first"), null, "internal fence is never an image response");
    for (let index = 0; index < 8; index++) {
      const key = `competing-${index}`;
      const [putWon, fenceWon] = await Promise.all([call("put", key), call("fence", key)]);
      assert.notEqual(putWon, fenceWon, "exactly one commit-time winner");
      assert.deepEqual(await call("get", key), putWon ? [1, 2, 3] : null);
      assert.equal(await call("put", key), false, "winner is never overwritten");
    }
  } finally { try { await mf?.dispose(); } finally { await rm(temporary, { recursive: true, force: true }); } }
});
