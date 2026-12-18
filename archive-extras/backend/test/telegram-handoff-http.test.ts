/** Synthetic transport/auth tests. No real Telegram, provider verification, production SQL session or customer secrets. */
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createTelegramHandoffPublicRequestHandler, createTelegramHandoffStaffRequestHandler,
  TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION,
  type TelegramHandoffPublicDependencies, type TelegramHandoffStaffDependencies } from "../src/workflows/telegram-handoff-http.js";
import { readBoundedJsonBody } from "../src/workflows/p4-validation.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { P6DomainError } from "../src/workflows/p6-repository.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER } from "../src/security/admin-security.js";
import { TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
import { TEST_ADMIN_SECURITY_INPUT, createSyntheticAccessFixture } from "./support/access-fixtures.js";
const config = validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT);
const reference = "RF-ORDER-SYNTHETIC"; const secret = "b".repeat(64); const support = "0123-4567-89AB";
const token = "synthetic-turnstile-token"; const expires = "2027-04-15T09:10:00.000Z";
// Keep the independently generated correlation value out of secret-substring assertions: a random hex ID may legitimately contain bbbb.
const correlation = `rf_${"c".repeat(32)}`;
const id = "10000000-0000-4000-8000-000000000099"; const csrf = "s".repeat(32);
const recovery = { expected_revision: 0, reason: "Synthetic independent phone verification", customer_contact_confirmed: true, duplicate_delivery_acknowledged: true };
function request(redeem = false, body: unknown = redeem ? { turnstile_token: token, browser_secret: secret } : { turnstile_token: token }, headers: Record<string, string> = {}, suffix = "") {
  return new Request(`${config.expectedPublicOrigin}/api/v1/public/orders/${reference}/instapay-recovery-handoff${redeem ? "/redeem" : ""}${suffix}`, {
    method: "POST", headers: { Host: config.expectedPublicHost, Origin: config.expectedPublicOrigin, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", "X-Request-ID":correlation, ...headers }, body: JSON.stringify(body),
  });
}
function staffRequest(assertion?: string, body: unknown = { support_code: support, ...recovery }, headers: Record<string, string> = {}, suffix = "") {
  return new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}/api/v1/admin/instapay/attempts/${id}/authorize-recovery-handoff${suffix}`, {
    method: "POST", headers: { Host: TEST_ADMIN_SECURITY_INPUT.expectedAdminHost, Origin: `https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`, "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/json", "X-Request-ID":correlation, Cookie: `${ADMIN_CSRF_COOKIE}=${csrf}`, [ADMIN_CSRF_HEADER]: csrf, ...(assertion ? { "Cf-Access-Jwt-Assertion": assertion } : {}), ...headers }, body: JSON.stringify(body),
  });
}
function dependencies(overrides: Partial<TelegramHandoffPublicDependencies> = {}, calls: string[] = []): TelegramHandoffPublicDependencies {
  return {
    admission: { global: async ({ action }) => { calls.push(`global:${action}`); return true; }, client: async ({ action }) => { calls.push(`client:${action}`); return true; } },
    turnstileVerifier: { verify: async (input) => { calls.push("verify"); return { success: true, action: input.expectedAction, hostname: input.expectedHostname }; } },
    withWorkflow: async (_signal, work) => { calls.push("factory"); return await work({
      createRecoveryHandoff: async (ref) => { calls.push(`create:${ref}`); return { supportCode: support, browserSecret: secret, expiresAt: expires, pollAfterSeconds: 5, hidden: "do-not-project" }; },
      redeemRecoveryHandoff: async (ref, value) => { assert.equal(value, secret); calls.push(`redeem:${ref}`); return { state: "ready", reference: ref, proofUpload: { capability: "synthetic-capability", expiresAt: expires }, hidden: "do-not-project" }; },
    }); }, ...overrides,
  };
}
function assertHeaders(response: Response) {
  assert.equal(response.headers.get("Cache-Control"), "no-store"); assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff"); assert.equal(response.headers.get("X-Request-ID"),correlation);
}
function rawBody(base: Request, body: BodyInit | null) { return new Request(base.url, { method: "POST", headers: base.headers, body, duplex: "half" } as RequestInit); }

test("Handoff public HTTP projects only transient customer fields after both admission stages and action-scoped verification", async () => {
  const calls: string[] = []; const handler = createTelegramHandoffPublicRequestHandler(config, dependencies({}, calls));
  const created = await handler(request()); assert.equal(created.status, 201); assertHeaders(created);
  assert.deepEqual((await created.json()).data, { support_code: support, browser_secret: secret, expires_at: expires, poll_after_seconds: 5 });
  assert.deepEqual(calls, [`global:${TELEGRAM_HANDOFF_CREATE_ACTION}`, `client:${TELEGRAM_HANDOFF_CREATE_ACTION}`, "verify", "factory", `create:${reference}`]);
  calls.length = 0; const ready = await handler(request(true)); assert.equal(ready.status, 200); assertHeaders(ready);
  assert.deepEqual((await ready.json()).data, { state: "ready", reference, proof_upload: { capability: "synthetic-capability", expires_at: expires } });
  assert.deepEqual(calls, [`global:${TELEGRAM_HANDOFF_REDEEM_ACTION}`, `client:${TELEGRAM_HANDOFF_REDEEM_ACTION}`, "verify", "factory", `redeem:${reference}`]);
  const pending = createTelegramHandoffPublicRequestHandler(config, dependencies({ withWorkflow: async (_signal, work) => await work({
    createRecoveryHandoff: async () => { throw new Error("not create"); }, redeemRecoveryHandoff: async () => ({ state: "pending", retryAfterSeconds: 4 }),
  }) }));
  const wait = await pending(request(true)); assert.equal(wait.status, 202); assertHeaders(wait); assert.equal(wait.headers.get("Retry-After"), "4");
  assert.deepEqual((await wait.json()).data, { state: "pending", retry_after_seconds: 4 });
});

test("Handoff public HTTP denies wrong hosts origins methods metadata references queries before admission", async () => {
  const calls: string[] = []; const handler = createTelegramHandoffPublicRequestHandler(config, dependencies({}, calls));
  const cases: [Request, number][] = [
    [request(false, undefined, { Host: "staff.synthetic.test" }), 404], [request(false, undefined, { Origin: "https://evil.synthetic.test" }), 404],
    [request(false, undefined, { "Sec-Fetch-Site": "cross-site" }), 400], [request(false, undefined, {}, "?browser_secret=forbidden"), 400],
    [new Request(request().url.replace(reference, "bad"), request()), 400],
    [new Request(request().url.replace("https:", "http:"), request()), 404],
    [new Request(request().url.replace(config.expectedPublicHost, `${config.expectedPublicHost}:8443`), request()), 404],
    ...["GET", "HEAD", "OPTIONS", "PUT"].map((method): [Request, number] => [new Request(request().url, { method, headers: request().headers }), 404]),
  ];
  for (const [input, status] of cases) { const response = await handler(input); assert.equal(response.status, status, input.url); assertHeaders(response); }
  assert.deepEqual(calls, []);
});

test("Handoff public HTTP requires global and trusted-client admission before reading body or acquiring SQL", async () => {
  for (const stage of ["global", "client"] as const) for (const kind of ["deny", "throw", "malformed"] as const) {
    let bodyReads = 0; let cancelled = 0; const calls: string[] = [];
    const dep = dependencies({}, calls);
    const admission = { ...dep.admission, [stage]: async () => { calls.push(stage); if (kind === "throw") throw new Error("synthetic private limiter"); return kind === "deny" ? false : undefined as unknown as boolean; } };
    const base = request(); const body = new ReadableStream<Uint8Array>({ pull() { bodyReads++; }, cancel() { cancelled++; } }, { highWaterMark: 0 });
    const response = await createTelegramHandoffPublicRequestHandler(config, { ...dep, admission })(rawBody(base, body));
    assert.equal(response.status, kind === "deny" ? 429 : 503); assertHeaders(response); assert.equal(bodyReads, 0); assert.equal(cancelled, 1);
    assert.ok(calls.every((call) => !["verify", "factory"].includes(call)));
    assert.doesNotMatch(await response.text(), /synthetic|private|limiter/u);
  }
});

test("Handoff JSON framing and strict fields reject oversized malformed encoded mismatched or code-only bodies", async () => {
  const calls: string[] = []; const handler = createTelegramHandoffPublicRequestHandler(config, dependencies({}, calls));
  const cases = [request(false, {}), request(true, { turnstile_token: token, support_code: support }), request(true, { turnstile_token: token, browser_secret: "x" }),
    request(false, { turnstile_token: token, browser_secret: secret }), request(false, { turnstile_token: "x".repeat(2049) }), request(false, []),
    request(false, undefined, { "Content-Type": "text/plain" }), request(false, undefined, { "Content-Type": "application/json; charset=iso-8859-1" }),
    request(false, undefined, { "Content-Encoding": "gzip" }), request(false, undefined, { "Content-Length": "4097" }),
    request(false, undefined, { "Content-Length": "0x" + new TextEncoder().encode(JSON.stringify({ turnstile_token: token })).length.toString(16) }), request(false, undefined, { "Content-Length": "1" }), request(false, undefined, { "Content-Length": "1000" }),
    rawBody(request(), " ".repeat(4097) + JSON.stringify({ turnstile_token: token })), rawBody(request(), "{bad}"), rawBody(request(), null),
    rawBody(request(), new Uint8Array([...new TextEncoder().encode('{"turnstile_token":"synthetic-'), 255, ...new TextEncoder().encode('-token"}')])),
  ];
  for (const input of cases) { const response = await handler(input); assert.equal(response.status, 400); assertHeaders(response); }
  assert.ok(calls.every((call) => !["verify", "factory"].includes(call)));
  const good = request(false, undefined, { "Content-Type": "application/json; charset=utf-8", "Content-Encoding": "identity", "Content-Length": String(new TextEncoder().encode(JSON.stringify({ turnstile_token: token })).length) });
  assert.equal((await handler(good)).status, 201);
});

test("Handoff public verification and domain errors fail closed without echoing credentials or existence", async () => {
  for (const change of [{ success: false }, { action: "wrong" }, { hostname: "wrong.synthetic.test" }]) {
    const calls: string[] = []; const response = await createTelegramHandoffPublicRequestHandler(config, dependencies({ turnstileVerifier: { verify: async () => ({ success: true, action: TELEGRAM_HANDOFF_CREATE_ACTION, hostname: config.expectedTurnstileHostname, ...change }) } }, calls))(request());
    assert.equal(response.status, 422); assert.ok(!calls.includes("factory")); assertHeaders(response);
  }
  for (const [error, status] of [[new P6DomainError("not_found"), 422], [new P6DomainError("capability_invalid"), 422], [new P6DomainError("capability_expired"), 422],
    [new P6DomainError("service_unavailable"), 503], [new Error(`synthetic SQL ${secret}`), 503]] as const) {
    const response = await createTelegramHandoffPublicRequestHandler(config, dependencies({ withWorkflow: async () => { throw error; } }))(request(true));
    assert.equal(response.status, status); assertHeaders(response); assert.doesNotMatch(await response.text(), /synthetic|SQL|bbbb|capability|not_found/u);
  }
});

test("Handoff public lifetime cancels stalled bodies and fences late admission verification and workflow factories", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let cancelled = 0; const calls: string[] = [];
  const slow = rawBody(request(), new ReadableStream({ cancel() { cancelled++; } }));
  const waiting = createTelegramHandoffPublicRequestHandler(config, dependencies({}, calls))(slow); await setImmediate(); t.mock.timers.tick(30000);
  assert.equal((await waiting).status, 503); assert.equal(cancelled, 1); assert.ok(!calls.includes("factory"));
  for (const stage of ["global", "client", "verify", "factory"] as const) {
    let release!: () => void; let domain = 0; let factories = 0; let operationSignal: AbortSignal | undefined;
    const block = async () => { await new Promise<void>((resolve) => { release = resolve; }); };
    const dep = dependencies({ withWorkflow: async (signal, work) => { factories++; operationSignal = signal; if (stage === "factory") await block(); return await work({
      createRecoveryHandoff: async () => { domain++; return { supportCode: support, browserSecret: secret, expiresAt: expires, pollAfterSeconds: 5 }; }, redeemRecoveryHandoff: async () => { throw new Error("not redeem"); },
    }); } });
    if (stage === "global" || stage === "client") dep.admission[stage] = async () => { await block(); return true; };
    if (stage === "verify") dep.turnstileVerifier.verify = async () => { await block(); return { success: true, action: TELEGRAM_HANDOFF_CREATE_ACTION, hostname: config.expectedTurnstileHostname }; };
    const pending = createTelegramHandoffPublicRequestHandler(config, dep)(request()); await setImmediate(); t.mock.timers.tick(30000);
    const response = await pending; assert.equal(response.status, 503); assertHeaders(response); release(); await setImmediate(); assert.equal(domain, 0);
    assert.equal(factories, stage === "factory" ? 1 : 0, "late verification/admission must not acquire a workflow");
    if (stage === "factory") assert.equal(operationSignal?.aborted, true);
  }
  const controller = new AbortController(); controller.abort();
  const denied = await createTelegramHandoffPublicRequestHandler(config, dependencies())(new Request(request(), { signal: controller.signal })); assert.equal(denied.status, 503);
});

test("Handoff staff HTTP requires verified approved identity exact mutation authority and strict revision consent", async () => {
  const access = await createSyntheticAccessFixture(); const assertion = await access.issueAssertion(); let calls = 0;
  const dep: TelegramHandoffStaffDependencies = { admission: { consume: async () => true }, withWorkflow: async (_signal, work) => await work({ authorizeRecoveryHandoff: async () => { calls++; return { paymentState: "awaiting_proof", revision: 1 }; } }) };
  const handler = createTelegramHandoffStaffRequestHandler(TEST_ADMIN_SECURITY_INPUT, dep, { assertionVerifier: access.verifier });
  const cases: [Request, number][] = [
    [staffRequest(), 401], [staffRequest(await access.issueAssertion({ email: "outsider@example.test" })), 401], [staffRequest(await access.issueAssertion({ useUntrustedKey: true })), 401],
    [staffRequest(assertion, undefined, { Host: config.expectedPublicHost }), 404], [staffRequest(assertion, undefined, { Origin: config.expectedPublicOrigin }), 403],
    [staffRequest(assertion, undefined, { [ADMIN_CSRF_HEADER]: "wrong" }), 403], [staffRequest(assertion, undefined, { Cookie: "" }), 403],
    [staffRequest(assertion, undefined, { "Sec-Fetch-Site": "cross-site" }), 403], [staffRequest(assertion, undefined, { "Content-Type": "text/plain" }), 403],
    [staffRequest(assertion, undefined, {}, "?secret=forbidden"), 400], [staffRequest(assertion, undefined, { "Content-Encoding": "gzip" }), 400],
    [staffRequest(assertion, { ...recovery, support_code: "bad" }), 422],
    ...[{ expected_revision: -1 }, { expected_revision: Number.MAX_SAFE_INTEGER + 1 }, { reason: "<bad>" }, { customer_contact_confirmed: false }, { duplicate_delivery_acknowledged: false }, { browser_secret: secret }].map((change): [Request, number] => [staffRequest(assertion, { support_code: support, ...recovery, ...change }), 400]),
    [rawBody(staffRequest(assertion), " ".repeat(4097)), 400], [staffRequest(assertion, undefined, { "Content-Length": "1" }), 400],
    [new Request(staffRequest(assertion).url, { headers: staffRequest(assertion).headers }), 404],
    [new Request(staffRequest(assertion).url.replace(id, "bad"), staffRequest(assertion)), 400],
  ];
  for (const [input, status] of cases) { const response = await handler(input); assert.equal(response.status, status); assertHeaders(response); }
  assert.equal(calls, 0);
});

test("Handoff staff HTTP projects no credential and reuses safe errors admission and authenticated attribution", async () => {
  const access = await createSyntheticAccessFixture(); const assertion = await access.issueAssertion(); const logs: unknown[] = [];
  const dep: TelegramHandoffStaffDependencies = { admission: { consume: async ({ actorId }) => { assert.ok(actorId); return true; } }, withWorkflow: async (_signal, work) => await work({
    authorizeRecoveryHandoff: async (attempt, code, input, actor) => { assert.equal(attempt, id); assert.equal(code, support); assert.deepEqual(input, recovery); assert.ok(actor.actorId); assert.match(actor.requestId, /^rf_/u);
      return { paymentState: "awaiting_proof", revision: 1, proofUpload: { capability: "synthetic-must-not-leak", expiresAt: expires } }; },
  }) };
  const handler = createTelegramHandoffStaffRequestHandler(TEST_ADMIN_SECURITY_INPUT, dep, { assertionVerifier: access.verifier, onSafeRequestLog: (record) => { logs.push(record); } });
  const response = await handler(staffRequest(assertion)); assert.equal(response.status, 200); assertHeaders(response);
  assert.deepEqual((await response.json()).data, { payment_state: "awaiting_proof", revision: 1 }); assert.doesNotMatch(JSON.stringify(logs), /support_code|reason|phone|synthetic-must-not-leak|0123|bbbb/u);
  for (const [error, status] of [[new P6DomainError("revision_conflict"), 409], [new P6DomainError("invalid_transition"), 422], [new P6DomainError("not_found"), 404], [new P6DomainError("service_unavailable"), 503], [new Error(`synthetic SQL ${secret}`), 500]] as const) {
    const failed = await createTelegramHandoffStaffRequestHandler(TEST_ADMIN_SECURITY_INPUT, { ...dep, withWorkflow: async () => { throw error; } }, { assertionVerifier: access.verifier })(staffRequest(assertion));
    assert.equal(failed.status, status); assertHeaders(failed); assert.doesNotMatch(await failed.text(), /synthetic|SQL|bbbb|proofUpload/u);
  }
  for (const deny of [false, undefined] as const) {
    const failed = await createTelegramHandoffStaffRequestHandler(TEST_ADMIN_SECURITY_INPUT, { ...dep, admission: { consume: async () => deny as boolean } }, { assertionVerifier: access.verifier })(staffRequest(assertion));
    assert.equal(failed.status, deny === false ? 429 : 503);
  }
});

test("Handoff staff lifetime includes authentication body factory SQL and cleanup without late domain invocation", async (t) => {
  const access = await createSyntheticAccessFixture(); const assertion = await access.issueAssertion(); const actor = await access.verifier.verify(assertion); t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const stage of ["auth", "body", "factory", "sql", "cleanup"] as const) {
    let release!: () => void; let calls = 0; let cancelled = 0; let retired = false; let operationSignal: AbortSignal | undefined;
    let entered!: () => void; const started = new Promise<void>((resolve) => { entered = resolve; });
    const block = async () => { entered(); await new Promise<void>((resolve) => { release = resolve; }); };
    const dep: TelegramHandoffStaffDependencies = { admission: { consume: async () => true }, withWorkflow: async (signal, work) => {
      operationSignal = signal; signal.addEventListener("abort", () => { retired = true; }, { once: true });
      if (stage === "factory") await block();
      const result = await work({ authorizeRecoveryHandoff: async () => { calls++; if (stage === "sql") { await block(); signal.throwIfAborted(); } return { paymentState: "awaiting_proof", revision: 1 }; } });
      if (stage === "cleanup") await block(); return result;
    } };
    const handler = createTelegramHandoffStaffRequestHandler(TEST_ADMIN_SECURITY_INPUT, dep, { assertionVerifier: { verify: async (value) => { if (stage === "auth") await block(); assert.equal(value, assertion); return actor; } } });
    const input = stage === "body" ? rawBody(staffRequest(assertion), new ReadableStream({ pull() { entered(); }, cancel() { cancelled++; } }, { highWaterMark: 0 })) : staffRequest(assertion);
    const pending = handler(input); await started; t.mock.timers.tick(30000);
    const response = await pending; assert.equal(response.status, 503); assertHeaders(response);
    if (stage === "body") { await setImmediate(); assert.equal(cancelled, 1); } else { release(); await setImmediate(); await setImmediate(); }
    assert.equal(calls, stage === "sql" || stage === "cleanup" ? 1 : 0);
    if (operationSignal) { assert.equal(operationSignal.aborted, true); assert.equal(retired, true); }
  }
});

test("Handoff factories refuse missing mandatory bundles", () => {
  for (const missing of [{ admission: undefined }, { admission: { global: async () => true } }, { withWorkflow: undefined }, { turnstileVerifier: undefined }]) {
    assert.throws(() => createTelegramHandoffPublicRequestHandler(config, { ...dependencies(), ...missing } as unknown as TelegramHandoffPublicDependencies), /Incomplete public handoff/u);
  }
  assert.throws(() => createTelegramHandoffStaffRequestHandler(TEST_ADMIN_SECURITY_INPUT, {} as TelegramHandoffStaffDependencies), /Incomplete staff handoff/u);
});


test("Handoff shared JSON reader strict UTF8 framing stays opt-in and aborted readers cancel", async () => {
  const invalidUtf8 = new Uint8Array([123, 34, 120, 34, 58, 34, 255, 34, 125]);
  await assert.rejects(() => readBoundedJsonBody(rawBody(request(), invalidUtf8), 4096, { strict: true }), /must contain JSON/u);
  assert.deepEqual(await readBoundedJsonBody(rawBody(request(), invalidUtf8), 4096), { x: "\ufffd" });
  const controller = new AbortController(); let cancelled = 0;
  const pending = readBoundedJsonBody(rawBody(request(), new ReadableStream({ cancel() { cancelled++; } })), 4096, { strict: true, signal: controller.signal });
  controller.abort(); await assert.rejects(() => pending, /abort/iu); assert.equal(cancelled, 1);
});
