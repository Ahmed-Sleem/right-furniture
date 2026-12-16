/** Local adapter/native binding proof only, not hosted ingress/header trust or worldwide quota proof. */
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { createWorkerHandoffAdmission, HANDOFF_ADMISSION_WAIT_MS, type WorkerHandoffAdmissionBindings } from "../src/adapters/worker-handoff-admission.js";
import { createTelegramHandoffPublicRequestHandler, TELEGRAM_HANDOFF_CREATE_ACTION as action, TELEGRAM_HANDOFF_REDEEM_ACTION as redeem } from "../src/workflows/telegram-handoff-http.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
const host = TEST_P5_WORKFLOW_INPUT.expectedPublicHost; const signal = () => new AbortController().signal;
function request(ip = "203.0.113.7", headers: Record<string, string> = {}, cf: unknown = { colo: "CAI" }) {
  const req = new Request(`https://${host}/api/v1/public/orders/RF-ORDER-SYNTHETIC/instapay-recovery-handoff`, { method: "POST", headers: {
    Host: host, Origin: `https://${host}`, "CF-Connecting-IP": ip, "Content-Type": "application/json", ...headers }, body: JSON.stringify({ turnstile_token: "synthetic-turnstile-token" }) });
  if (cf !== undefined) Object.defineProperty(req, "cf", { value: cf }); return req;
}
function fixture() {
  const calls: { name: string; key: string }[] = [];
  const bindings = Object.fromEntries(["publicAggregate", "publicClient", "staffAggregate", "staffActor"].map((name) => [name, { async limit({ key }: { key: string }) { calls.push({ name, key }); return { success: true }; } }])) as unknown as WorkerHandoffAdmissionBindings;
  const keyMaterial = new Uint8Array(32).fill(39);
  return { calls, bindings, keyMaterial, create: () => createWorkerHandoffAdmission({ publicHost: host, keyMaterial, bindings }) };
}

test("Worker handoff identity canonicalizes IPv4 mapped IPv6 and IPv6 prefixes without caller ID bypass", async () => {
  const f = fixture(); const a = await f.create();
  const call = async (ip: string, headers = {}) => { await a.public.client({ action, signal: signal(), request: request(ip, headers) }); return f.calls.at(-1)!.key; };
  const v4 = await call("203.0.113.7");
  assert.equal(await call("::ffff:203.0.113.7"), v4); assert.equal(await call("0:0:0:0:0:ffff:cb00:7107"), v4);
  assert.equal(await call("203.0.113.7", { "X-Request-ID": "rf_changedcaller_1234567", "X-Forwarded-For": "1.1.1.1", Forwarded: "for=8.8.8.8", "True-Client-IP": "9.9.9.9" }), v4);
  assert.notEqual(await call("203.0.113.8"), v4);
  const v6 = await call("2001:db8:1234:5678::1"); assert.equal(await call("2001:0DB8:1234:5678:ffff:0:0:ffff"), v6);
  assert.notEqual(await call("2001:db8:1234:5679::1"), v6);
  assert.ok(f.calls.every((c) => /:client:[a-f0-9]{64}$/u.test(c.key)));
  assert.doesNotMatch(JSON.stringify(f.calls), /203\.0|2001:|ffff|X-Forwarded|changedcaller/u);
});

test("Worker handoff ingress rejects missing fake context Worker hops unsupported translation and malformed addresses", async () => {
  const f = fixture(); const a = await f.create();
  const bad = [request("203.0.113.7", {}, null), request("203.0.113.7", {}, { colo: "bad-colo" }), new Request(request()),
    ...["", "203.0.113.7, 1.1.1.1", "127.1", "030.0.0.1", "999.0.0.1", "1.2.3.4:80", "::1%eth0", "[::1]", "https://evil.test", "a".repeat(46), "2a06:98c0:3600::103"].map((ip) => request(ip)),
    ...["CF-Worker", "CF-EW-Via", "X-Real-IP", "CF-Connecting-IPv6", "CF-Pseudo-IPv4"].map((h) => request("203.0.113.7", { [h]: "unsupported" })),
    request("203.0.113.7", { Host: "evil.synthetic.test" })];
  for (const req of bad) await assert.rejects(() => a.public.client({ action, signal: signal(), request: req }), /unavailable/u);
  assert.deepEqual(f.calls, []);
});

test("Worker handoff keys separate operation host role and signing material and snapshot native methods", async () => {
  const f = fixture(); const a = await f.create();
  await a.public.global({ action, signal: signal() }); await a.public.global({ action, signal: signal() }); assert.equal(f.calls[0]!.key, f.calls[1]!.key);
  await a.public.client({ action, signal: signal(), request: request() }); const client = f.calls.at(-1)!.key;
  await a.public.client({ action: redeem, signal: signal(), request: request() }); assert.notEqual(f.calls.at(-1)!.key, client);
  await a.staff.consume({ actorId: "v4:203.0.113.7", signal: signal() });
  assert.equal(f.calls.at(-2)!.name, "staffAggregate"); assert.equal(f.calls.at(-1)!.name, "staffActor"); assert.notEqual(f.calls.at(-1)!.key.split(":").at(-1), client.split(":").at(-1));
  const second = await f.create(); await second.public.client({ action, signal: signal(), request: request() }); assert.equal(f.calls.at(-1)!.key, client);
  const other = await createWorkerHandoffAdmission({ publicHost: "other.synthetic.test", keyMaterial: f.keyMaterial, bindings: f.bindings });
  const req = request(); const otherReq = new Request(req.url.replace(host, "other.synthetic.test"), { ...{}, headers: { Host: "other.synthetic.test", "CF-Connecting-IP": "203.0.113.7" } }); Object.defineProperty(otherReq, "cf", { value: { colo: "CAI" } });
  await other.public.client({ action, signal: signal(), request: otherReq }); assert.notEqual(f.calls.at(-1)!.key.split(":").at(-1), client.split(":").at(-1), "HKDF host separation is independent of the public key prefix");
  f.keyMaterial.fill(71); const changed = await f.create(); await changed.public.client({ action, signal: signal(), request: request() }); assert.notEqual(f.calls.at(-1)!.key, client);
  f.bindings.publicClient.limit = async () => { throw new Error("changed method"); };
  await a.public.client({ action, signal: signal(), request: request() }); assert.equal(f.calls.at(-1)!.key, client);
  await assert.rejects(() => a.public.global({ action: "arbitrary" as typeof action, signal: signal() }), /unavailable/u);
  for (const actorId of ["", "x".repeat(257), "bad\nactor", "\ud800"]) await assert.rejects(() => a.staff.consume({ actorId, signal: signal() }), /unavailable/u);
  for (const bytes of [new Uint8Array(31), new Uint8Array(65)]) await assert.rejects(() => createWorkerHandoffAdmission({ publicHost: host, keyMaterial: bytes, bindings: f.bindings }), /unavailable/u);
  await assert.rejects(() => createWorkerHandoffAdmission({ publicHost: host, keyMaterial: f.keyMaterial, bindings: {} as WorkerHandoffAdmissionBindings }), /unavailable/u);
});

test("Worker handoff native denials errors and stalled calls fail closed with no late actor check", async (t) => {
  for (const value of [false, undefined, "yes", new Error("private limiter data")] as const) {
    const f = fixture(); let actors = 0;
    f.bindings.staffAggregate.limit = async () => { if (value instanceof Error) throw value; return { success: value } as { success: boolean }; };
    f.bindings.staffActor.limit = async () => { actors++; return { success: true }; };
    const a = await f.create();
    if (value === false) assert.equal(await a.staff.consume({ actorId: "synthetic-staff", signal: signal() }), false);
    else await assert.rejects(() => a.staff.consume({ actorId: "synthetic-staff", signal: signal() }), { message: "Handoff admission is unavailable." });
    assert.equal(actors, 0);
  }
  const f = fixture(); let release!: (v: { success: boolean }) => void;
  f.bindings.staffAggregate.limit = async () => await new Promise((resolve) => { release = resolve; });
  const a = await f.create(); t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = a.staff.consume({ actorId: "synthetic-staff", signal: signal() }); const rejected = assert.rejects(pending, /unavailable/u);
  await setImmediate(); t.mock.timers.tick(HANDOFF_ADMISSION_WAIT_MS); await rejected; release({ success: true }); await setImmediate(); assert.deepEqual(f.calls, []);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(() => a.public.global({ action, signal: controller.signal }), /unavailable/u); assert.deepEqual(f.calls, []);
});

test("Worker handoff concrete adapter composes with HTTP and blocks missing trusted ingress before verification or SQL", async () => {
  const f = fixture(); const a = await f.create(); let verified = 0; let sql = 0;
  const handler = createTelegramHandoffPublicRequestHandler(validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT), { admission: a.public,
    turnstileVerifier: { verify: async (v) => { verified++; return { success: true, action: v.expectedAction, hostname: v.expectedHostname }; } },
    withWorkflow: async (_s, work) => { sql++; return await work({ createRecoveryHandoff: async () => ({ supportCode: "0123-4567-89AB", browserSecret: "a".repeat(64), expiresAt: "2027-04-15T09:10:00Z", pollAfterSeconds: 5 }), redeemRecoveryHandoff: async () => ({ state: "pending", retryAfterSeconds: 5 }) }); },
  });
  const denied = await handler(new Request(request())); assert.equal(denied.status, 503); assert.equal(verified, 0); assert.equal(sql, 0);
  const ok = await handler(request()); assert.equal(ok.status, 201); assert.equal(verified, 1); assert.equal(sql, 1);
});

test("Worker handoff adapter runs against real local workerd limiter bindings without hosted quota claims", async () => {
  const temporary = await mkdtemp(resolve(tmpdir(), "rf-handoff-limit-")); let mf: Miniflare | undefined;
  try {
    const path = resolve(temporary, "entry.js");
    await build({ stdin: { contents: `import {createWorkerHandoffAdmission} from ${JSON.stringify(resolve(import.meta.dirname, "../src/adapters/worker-handoff-admission.ts"))};
      export default { async fetch(request,env){const a=await createWorkerHandoffAdmission({publicHost:${JSON.stringify(host)},keyMaterial:new Uint8Array(32).fill(39),bindings:{publicAggregate:env.A,publicClient:env.C,staffAggregate:env.S,staffActor:env.U}});
      return Response.json(await a.public.global({action:"instapay_handoff_create",signal:request.signal}));}};`, resolveDir: import.meta.dirname }, outfile: path, bundle: true, platform: "browser", format: "esm", target: "es2022" });
    mf = new Miniflare(convertV4MiniflareOptions({ modules: [{ type: "ESModule", path: "entry.js", contents: await readFile(path, "utf8") }], compatibilityDate: "2026-11-29",
      ratelimits: Object.fromEntries(["A", "C", "S", "U"].map((name, i) => [name, { namespace_id: String(70 + i), simple: { limit: 2, period: 60 } }])) }));
    const values: unknown[] = []; for (let i = 0; i < 8; i++) values.push(await (await mf.dispatchFetch(`https://${host}/`)).json());
    assert.equal(values[0], true); assert.ok(values.includes(false)); assert.ok(values.every((v) => typeof v === "boolean"));
  } finally { await mf?.dispose(); await rm(temporary, { recursive: true, force: true }); }
});
