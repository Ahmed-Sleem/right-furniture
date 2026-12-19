/** Hidden browser state/Fetch protocol integration, never real provider/network/DB/phone identity acceptance. */
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { TelegramHandoffClient, HANDOFF_MAX_CHECKS, HANDOFF_RESPONSE_LIMIT } from "../src/checkout/telegram-handoff.js";
import { TELEGRAM_HANDOFF_TTL_MS, TELEGRAM_HANDOFF_POLL_MS } from "../src/workflows/telegram-handoff-contract.js";
import { createTelegramHandoffPublicRequestHandler } from "../src/workflows/telegram-handoff-http.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
import { HttpConnectionError, jsonResponseValue } from "../src/browser/http.js";
const reference = "RF-ORDER-SYNTHETIC"; const token = "synthetic-fresh-turnstile-token";
const secret = "a".repeat(64); const code = "0123-4567-89AB"; const capability = "synthetic-private-capability";
const now = Date.parse("2026-11-29T10:00:00.000Z");
const expires = new Date(now + TELEGRAM_HANDOFF_TTL_MS).toISOString();
const created = () => ({ support_code: code, browser_secret: secret, expires_at: expires, poll_after_seconds: 5, unknown: "drop" });
const pending = (delay = 5) => ({ state: "pending", retry_after_seconds: delay });
const ready = () => ({ state: "ready", reference, proof_upload: { capability, expires_at: new Date(now+3600000).toISOString(), hidden: secret } });
const envelope = (data: unknown, status: number, headers: HeadersInit = {}) => new Response(JSON.stringify({ data, request_id: "rf_synthetic_handoff_client_0001" }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });
function clock() { let wall = now; let mono = 0; return { now: () => wall, clock: () => mono, advance(ms: number) { wall += ms; mono += ms; }, back() { mono--; }, wallBack(ms: number) { wall -= ms; } }; }
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }

test("Handoff client canonical same-origin requests keep browser authority out of snapshots and transfer ready capability once", async () => {
  const c = clock(); const sent: { path: string; init: RequestInit }[] = [];
  const responses = [envelope(created(), 201), envelope(pending(8), 202), envelope(ready(), 200)];
  const client = new TelegramHandoffClient(reference, { ...c, fetcher: async (path, init) => { sent.push({ path, init }); return responses.shift()!; } });
  assert.equal(client.snapshot().phase, "idle");
  assert.deepEqual(await client.create(token), { phase: "waiting", supportCode: code, expiresAt: expires, expiresAfterMs: TELEGRAM_HANDOFF_TTL_MS, checkAfterMs: 5000, canCheck: false });
  assert.ok(!JSON.stringify(client).includes(secret)); assert.ok(!JSON.stringify(client.snapshot()).includes(secret));
  await assert.rejects(() => client.create(token), HttpConnectionError); await assert.rejects(() => client.check(token), HttpConnectionError); assert.equal(sent.length, 1);
  c.advance(5000); assert.equal((await client.check(token)).checkAfterMs, 8000);
  c.advance(8000); assert.equal((await client.check(token)).phase, "ready");
  assert.equal(client.snapshot().supportCode, undefined); assert.ok(!JSON.stringify(client).includes(capability)); assert.ok(!JSON.stringify(client.snapshot()).includes(capability));
  assert.deepEqual(client.takeContinuation(), { reference, capability, expiresAt: ready().proof_upload.expires_at }); assert.equal(client.takeContinuation(), undefined); assert.equal(client.snapshot().phase, "consumed");
  assert.equal(sent.length, 3);
  for (const [n, { path, init }] of sent.entries()) {
    assert.equal(path, `/api/v1/public/orders/${reference}/instapay-recovery-handoff${n ? "/redeem" : ""}`); assert.ok(!path.includes(secret));
    assert.equal(init.method, "POST"); assert.equal(init.mode, "same-origin"); assert.equal(init.credentials, "same-origin"); assert.equal(init.cache, "no-store"); assert.equal(init.redirect, "error"); assert.equal(init.referrerPolicy, "no-referrer");
    assert.deepEqual(JSON.parse(init.body as string), { turnstile_token: token, ...(n ? { browser_secret: secret } : {}) });
    assert.equal(new Headers(init.headers).get("Content-Type"), "application/json");
  }
  client.close();
});
test("Handoff client never retries lost creation or rotates authority and uses same secret for explicit uncertain checks", async () => {
  const c = clock(); let calls = 0;
  const lost = new TelegramHandoffClient(reference, { ...c, fetcher: async () => { calls++; throw new Error("SECRET diagnostic"); } });
  assert.equal((await lost.create(token)).phase, "uncertain"); assert.equal(calls, 1); assert.equal(lost.snapshot().canCheck, false);
  await assert.rejects(() => lost.create(token)); await assert.rejects(() => lost.check(token)); assert.equal(calls, 1); lost.close();
  const bodies: string[] = [];
  const client = new TelegramHandoffClient(reference, { ...c, fetcher: async (_path, init) => { bodies.push(init.body as string); if (bodies.length === 1) return envelope(created(), 201); if (bodies.length === 2) throw new Error("unknown acceptance"); return envelope(ready(), 200); } });
  await client.create(token); c.advance(5000); assert.equal((await client.check(token)).phase, "uncertain");
  assert.equal(client.snapshot().canCheck, false); c.advance(5000); assert.equal(client.snapshot().canCheck, true, "same held challenge remains usable after uncertain check"); assert.equal((await client.check(token)).phase, "ready");
  assert.equal(JSON.parse(bodies[1]!).browser_secret, secret); assert.equal(JSON.parse(bodies[2]!).browser_secret, secret); client.close();
});
test("Handoff client closes/aborts busy native requests and cancels late bodies without resurrecting authority", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const c = clock(); const response = deferred<Response>(); let native: AbortSignal | null | undefined; let cancelled = 0;
  const client = new TelegramHandoffClient(reference, { ...c, fetcher: async (_path, init) => { native = init.signal; return await response.promise; } });
  const starting = client.create(token); assert.equal(client.snapshot().phase, "creating"); await assert.rejects(() => client.create(token));
  client.close(); const wasAborted = native?.aborted; t.mock.timers.tick(15000); assert.equal((await starting).phase, "closed"); assert.equal(wasAborted, true);
  response.resolve(new Response(new ReadableStream({ cancel() { cancelled++; } }, { highWaterMark: 0 })));
  await setImmediate(); assert.equal(cancelled, 1); assert.equal(client.snapshot().phase, "closed"); assert.equal(client.takeContinuation(), undefined);
});
test("Handoff client blocks overlapping checks and cannot revive expired or closed credentials from late ready responses", async () => {
  for (const end of ["expire", "close"] as const) {
    const c = clock(); const waiting = deferred<Response>(); let calls = 0;
    const client = new TelegramHandoffClient(reference, { ...c, fetcher: async () => ++calls === 1 ? envelope(created(), 201) : await waiting.promise });
    await client.create(token); c.advance(5000); const checking = client.check(token);
    assert.equal(client.snapshot().phase, "checking"); await assert.rejects(() => client.check(token)); assert.equal(calls, 2);
    if (end === "expire") c.advance(TELEGRAM_HANDOFF_TTL_MS); else client.close();
    waiting.resolve(envelope(ready(), 200)); assert.equal((await checking).phase, end === "expire" ? "expired" : "closed");
    assert.equal(client.takeContinuation(), undefined); assert.equal(client.snapshot().supportCode, undefined); client.close();
  }
});
test("Handoff client has total native timeout and retires its busy phase without an automatic second request", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] }); const c = clock(); let calls = 0; let native: AbortSignal | null | undefined;
  const client = new TelegramHandoffClient(reference, { ...c, timeoutMs: 10, fetcher: async (_path, init) => { calls++; native = init.signal; return await new Promise<Response>(() => {}); } });
  const start = client.create(token); t.mock.timers.tick(10); await setImmediate(); const phase = client.snapshot().phase; const aborted = native?.aborted; client.close(); await start; assert.equal(phase, "uncertain"); assert.equal(aborted, true); assert.equal(calls, 1);
});
test("Handoff client enforces elapsed expiry backward-clock refusal bounded checks and no automatic polling", async () => {
  const c = clock(); let calls = 0;
  const client = new TelegramHandoffClient(reference, { ...c, fetcher: async () => { calls++; return calls === 1 ? envelope(created(), 201) : envelope(pending(), 202); } });
  await client.create(token); c.advance(TELEGRAM_HANDOFF_TTL_MS); c.wallBack(TELEGRAM_HANDOFF_TTL_MS); assert.equal(client.snapshot().phase, "expired"); assert.equal(calls, 1); assert.equal(client.snapshot().supportCode, undefined); await assert.rejects(() => client.check(token)); client.close();
  const badClock = clock(); const other = new TelegramHandoffClient(reference, { ...badClock, fetcher: async () => envelope(created(), 201) }); await other.create(token); badClock.back(); assert.throws(() => other.snapshot(), HttpConnectionError); other.close();
  const badWall = new TelegramHandoffClient(reference, { now: () => NaN }); assert.throws(() => badWall.snapshot(), HttpConnectionError); badWall.close();
  // Explicit-check ceiling independently retires even before the challenge TTL; no timer dispatches checks.
  const bounded = clock(); let polls = 0;
  const capped = new TelegramHandoffClient(reference, { ...bounded, fetcher: async () => { polls++; return polls === 1 ? envelope({ ...created(), expires_at: new Date(now+86400000).toISOString() }, 201) : envelope(pending(), 202); } });
  await capped.create(token);
  for (let n=0; n<HANDOFF_MAX_CHECKS-1; n++) { bounded.advance(TELEGRAM_HANDOFF_POLL_MS); assert.equal((await capped.check(token)).phase, "waiting"); }
  bounded.advance(TELEGRAM_HANDOFF_POLL_MS); assert.equal((await capped.check(token)).phase, "support_required"); assert.equal(polls, HANDOFF_MAX_CHECKS+1); assert.equal(capped.snapshot().supportCode,undefined); capped.close();
});
test("Handoff client rejects malformed wire/status/authority and limits JSON envelopes to16KiB", async () => {
  for (const data of [{ ...created(), support_code: "bad" }, { ...created(), browser_secret: "phone-code" }, { ...created(), expires_at: "bad" }, { ...created(), poll_after_seconds: 0 }]) {
    const client = new TelegramHandoffClient(reference, { now: () => now, fetcher: async () => envelope(data, 201) }); assert.equal((await client.create(token)).phase, "uncertain"); assert.equal(client.snapshot().canCheck, false); client.close();
  }
  for (const data of [{ ...ready(), reference: "RF-OTHER-SYNTHETIC" }, { ...ready(), proof_upload: { capability: "", expires_at: expires } }, { ...ready(), proof_upload: { capability, expires_at: new Date(now+86405001).toISOString() } }, pending(601)]) {
    const c = clock(); let calls=0; const client = new TelegramHandoffClient(reference, { ...c, fetcher: async () => ++calls===1 ? envelope(created(),201) : envelope(data, data.state === "pending" ? 202 : 200) });
    await client.create(token); c.advance(5000); assert.equal((await client.check(token)).phase,"uncertain"); assert.equal(client.takeContinuation(),undefined); client.close();
  }
  let cancelled=0;
  const large = new TelegramHandoffClient(reference, { now: () => now, fetcher: async () => new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(JSON.stringify({ data: { ...created(), pad: "x".repeat(HANDOFF_RESPONSE_LIMIT) }, request_id: "rf_synthetic_handoff_client_0001" }))); controller.close(); }, cancel() { cancelled++; } }), { headers: { "Content-Type":"application/json", "Cache-Control":"no-store", "Content-Length":String(HANDOFF_RESPONSE_LIMIT+1) } }) });
  assert.equal((await large.create(token)).phase,"uncertain"); assert.equal(cancelled,1); large.close();
  let streamedCancel = 0;
  const streamed = new TelegramHandoffClient(reference, { now: () => now, fetcher: async () => {
    let sent = false;
    return new Response(new ReadableStream({ pull(controller) {
      if (sent) { controller.close(); return; } sent = true;
      controller.enqueue(new TextEncoder().encode(JSON.stringify({ data: { ...created(), pad: "x".repeat(HANDOFF_RESPONSE_LIMIT) }, request_id: "rf_synthetic_handoff_client_0001" })));
    }, cancel() { streamedCancel++; } }, { highWaterMark: 0 }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  } });
  assert.equal((await streamed.create(token)).phase, "uncertain"); assert.equal(streamedCancel, 1); streamed.close();
  for (const maximum of [0, -1, 1.5, Number.NaN, 1048577]) await assert.rejects(() => jsonResponseValue(envelope({},200), new AbortController().signal, maximum), HttpConnectionError);
});
test("Handoff client terminal refusal and ready expiry erase credentials; invalid reference/token never reaches Fetch", async () => {
  assert.throws(() => new TelegramHandoffClient("../secret"));
  const c = clock(); let calls=0; const client=new TelegramHandoffClient(reference,{...c,fetcher:async()=> ++calls===1?envelope(created(),201):new Response(JSON.stringify({ error: { code: "unprocessable_entity", request_id: "rf_synthetic_handoff_client_0001" } }), { status: 422, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } })});
  await assert.rejects(()=>client.create("short")); assert.equal(calls,0); await client.create(token); c.advance(5000); assert.equal((await client.check(token)).phase,"support_required"); assert.equal(client.snapshot().supportCode,undefined); await assert.rejects(()=>client.create(token)); client.close();
  let n=0; const readyClient=new TelegramHandoffClient(reference,{...c,fetcher:async()=> ++n===1?envelope(created(),201):envelope(ready(),200)}); await readyClient.create(token); c.advance(5000); await readyClient.check(token); c.advance(3600000); assert.equal(readyClient.takeContinuation(),undefined); assert.equal(readyClient.snapshot().phase,"expired"); readyClient.close();
});
test("Handoff client uses existing HTTP action/form/response owners without active runtime wiring", async () => {
  const config=validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT);const c=clock();let calls=0;
  const handler=createTelegramHandoffPublicRequestHandler(config,{admission:{global:async()=>true,client:async()=>true},turnstileVerifier:{verify:async(input)=>({success:true,action:input.expectedAction,hostname:input.expectedHostname})},withWorkflow:async(_signal,work)=>await work({createRecoveryHandoff:async()=>({supportCode:code,browserSecret:secret,expiresAt:expires,pollAfterSeconds:5}),redeemRecoveryHandoff:async(ref,value)=>{assert.equal(ref,reference);assert.equal(value,secret);return {state:"ready",reference,proofUpload:{capability,expiresAt:ready().proof_upload.expires_at}};}})});
  const client=new TelegramHandoffClient(reference,{...c,fetcher:async(path,init)=>{calls++;const headers=new Headers(init.headers);headers.set("Host",config.expectedPublicHost);headers.set("Origin",config.expectedPublicOrigin);return await handler(new Request(config.expectedPublicOrigin+path,{...init,headers}));}});
  assert.equal((await client.create(token)).phase,"waiting");c.advance(5000);assert.equal((await client.check(token)).phase,"ready");assert.equal(client.takeContinuation()?.capability,capability);assert.equal(calls,2);client.close();
});
