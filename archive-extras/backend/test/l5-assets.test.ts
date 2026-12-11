import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { buildAdminSite } from "../scripts/build-admin.js";
import { ADMIN_SITE_CSS_LIMIT, ADMIN_SITE_GZIP_LIMIT, ADMIN_SITE_JS_LIMIT, isAdminSitePath, validatedAdminSiteBundle, type AdminSiteBundle } from "../src/admin-site/contract.js";
import { createAdminSiteRequestHandler } from "../src/admin-site/handler.js";
import { createNodeApplicationHandler } from "../src/adapters/node.js";
import { createWorkerStaticAssetRequestHandler } from "../src/adapters/worker-production.js";
import { TEST_FOUNDATION_CONFIG } from "../src/config.js";
import { ADMIN_WORKSPACE_CSP } from "../src/security/admin-headers.js";
import { applicationRouteOwnerForRequest } from "../src/routes.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";

import { p6Png } from "./support/p6-fixtures.js";

const built = buildAdminSite();
const host = TEST_ADMIN_SECURITY_INPUT.expectedAdminHost;
function request(path = "/staff/", assertion?: string, method = "GET", origin = `https://${host}`, hostHeader = host): Request {
  return new Request(`${origin}${path}`, { method, headers: { Host: hostHeader, ...(assertion === undefined ? {} : { "Cf-Access-Jwt-Assertion": assertion }) } });
}
function privateHeaders(response: Response): void {
  assert.equal(response.headers.get("Cache-Control"), "no-store"); assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY"); assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
}
async function waitFor(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!check()) { if (Date.now() > deadline) assert.fail("Expected workspace transition did not complete."); await new Promise((resolve) => setTimeout(resolve, 10)); }
}

test("L5 build is deterministic, fingerprinted, licensed and within native browser bundle budgets", async () => {
  const first = await built; const second = await buildAdminSite();
  assert.deepEqual(first.bundle, second.bundle);
  for (const [asset, extension] of [[first.bundle.script, "js"], [first.bundle.style, "css"]] as const) {
    assert.equal(asset.path, `/staff/assets/app-${createHash("sha256").update(asset.body).digest("hex")}.${extension}`);
  }
  assert.ok(first.metrics.javascriptBytes <= ADMIN_SITE_JS_LIMIT); assert.ok(first.metrics.gzipBytes <= ADMIN_SITE_GZIP_LIMIT); assert.ok(first.metrics.cssBytes <= ADMIN_SITE_CSS_LIMIT);
  assert.deepEqual(first.emittedInputs.filter((path) => path.includes("/locales/")), ["node_modules/zod/v4/locales/en.js"], "tree-shaken entry must not pull all validation locales");
  assert.match(first.bundle.script.body, /Zod license/); assert.match(first.bundle.script.body, /MIT License/);
  assert.doesNotMatch(first.bundle.script.body, /sourceMappingURL|node:|Cf-Access-Jwt-Assertion|createRemoteJWKSet|P5OrderRepository|jsdom/u);
  assert.ok(first.inputs.includes("src/admin/browser-validation.ts"));
  assert.ok(first.inputs.every((path) => !path.includes("node_modules/") || path.startsWith("node_modules/zod/")));
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(pkg.scripts.build, /tsx scripts\/build-admin\.ts/u); assert.equal(pkg.devDependencies.esbuild, "0.28.2"); assert.equal(pkg.dependencies.esbuild, undefined);
  for (const file of ["../src/routes.ts", "../src/admin-site/handler.ts", "../scripts/build-admin.ts"]) {
    assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), "utf8"), /["'`]\/staff(?:\/|["'`])/u, "root/prefix must come from one contract");
  }
});

test("L5 asset manifest copies exact bounded code paths and reserves aliases from public fallback", async () => {
  const { bundle } = await built;
  const input = { script: { ...bundle.script }, style: { ...bundle.style } }; const copy = validatedAdminSiteBundle(input);
  input.script.body = "changed"; assert.equal(copy.script.body, bundle.script.body); assert.ok(Object.isFrozen(copy.script));
  for (const value of [undefined, {}, { ...bundle, script: undefined }, { ...bundle, script: { ...bundle.script, body: "" } },
    { ...bundle, style: { ...bundle.style, body: "x".repeat(ADMIN_SITE_CSS_LIMIT + 1) } },
    { ...bundle, script: { ...bundle.script, body: "x".repeat(ADMIN_SITE_JS_LIMIT + 1) } },
    { ...bundle, script: { ...bundle.script, path: "https://evil.test/asset.js" } },
    { ...bundle, script: { ...bundle.script, path: bundle.script.path + "?SECRET" } }]) assert.throws(() => validatedAdminSiteBundle(value as AdminSiteBundle));
  for (const path of ["/staff", "/staff/", bundle.script.path, "/STAFF/assets/x", "/%73taff/assets/x", "/staff%2fassets/x", "/staff\\assets/x"]) assert.ok(isAdminSitePath(path), path);
  for (const path of ["/", "/staffing/", "/assets/public.js"]) assert.equal(isAdminSitePath(path), false);
});

test("L5 serves HTML, script and style only after P3 Access and exact HTTPS host with private header policy", async () => {
  const { bundle } = await built; const access = await createSyntheticAccessFixture(); const assertion = await access.issueAssertion();
  const logs: unknown[] = [];
  const handler = createAdminSiteRequestHandler(TEST_ADMIN_SECURITY_INPUT, { assertionVerifier: access.verifier, onSafeRequestLog: (record) => { logs.push(record); } }, bundle);
  for (const path of ["/staff/", bundle.script.path, bundle.style.path]) {
    const denied = await handler(request(path)); assert.equal(denied.status, 401); privateHeaders(denied); assert.ok(!(await denied.text()).includes(bundle.script.body));
    for (const method of ["GET", "HEAD"]) {
      const response = await handler(request(path, assertion, method)); assert.equal(response.status, 200); privateHeaders(response);
      assert.equal(response.headers.get("Content-Security-Policy"), ADMIN_WORKSPACE_CSP); assert.equal(response.headers.get("Cross-Origin-Resource-Policy"), "same-origin");
      assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow, noarchive"); assert.equal(response.headers.get("Set-Cookie"), null);
      assert.match(response.headers.get("Content-Type")!, path.endsWith(".js") ? /text\/javascript/u : path.endsWith(".css") ? /text\/css/u : /text\/html/u);
      if (method === "HEAD") assert.equal(await response.text(), "");
    }
    for (const [origin, hostHeader] of [["http://" + host, host], ["https://www.synthetic-shop.test", "www.synthetic-shop.test"], [`https://${host}`, "wrong.synthetic.test"], [`https://${host}:8443`, host]]) {
      const wrong = await handler(request(path, assertion, "GET", origin, hostHeader)); assert.equal(wrong.status, 404); privateHeaders(wrong);
    }
  }
  const outsider = await handler(request("/staff/", await access.issueAssertion({ email: "outsider@example.test" }))); assert.equal(outsider.status, 401);
  const html = await (await handler(request("/staff/", assertion))).text(); const dom = new JSDOM(html);
  try {
    assert.equal(dom.window.document.documentElement.lang, "en"); assert.ok(dom.window.document.querySelector("meta[name=viewport]"));
    assert.equal(dom.window.document.querySelectorAll("script").length, 1); assert.equal(dom.window.document.querySelector("script")!.src, bundle.script.path);
    assert.ok(dom.window.document.querySelector("script")!.defer); assert.equal(dom.window.document.querySelector("script")!.textContent, "");
    assert.equal(dom.window.document.querySelectorAll("style,[style],[onclick],base,iframe").length, 0);
    assert.equal(dom.window.document.querySelector("link")!.getAttribute("href"), bundle.style.path);
    assert.doesNotMatch(html, /csrf|staff-synthetic|demo|local-unmounted|preview|Sample customer/u);
    assert.doesNotMatch(ADMIN_WORKSPACE_CSP, /unsafe-inline|unsafe-eval|https:|sandbox/u);
    for (const directive of ["default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'self'", "form-action 'none'", "frame-ancestors 'none'"]) assert.ok(ADMIN_WORKSPACE_CSP.includes(directive));
  } finally { dom.window.close(); }
  assert.ok(logs.length > 0); assert.ok(!JSON.stringify(logs).includes(assertion));
});

test("L5 canonical handler denies unknown, query, encoded and non-read requests without SPA redirect", async () => {
  const { bundle } = await built; const access = await createSyntheticAccessFixture(); const assertion = await access.issueAssertion();
  const handler = createAdminSiteRequestHandler(TEST_ADMIN_SECURITY_INPUT, { assertionVerifier: access.verifier }, bundle);
  for (const path of ["/staff", "/staff/?SECRET=1", "/staff/unknown", "/staff/assets/unknown.js", bundle.script.path + ".map", "/%73taff/", "/staff/assets/../../package.json"]) {
    const response = await handler(request(path, assertion)); assert.equal(response.status, 404); assert.equal(response.headers.get("Location"), null); assert.ok(!(await response.text()).includes("<!doctype html>"));
  }
  for (const method of ["POST", "PUT", "OPTIONS", "DELETE"]) assert.equal((await handler(request("/staff/", assertion, method))).status, 404);
});

test("L5 optional composition requires complete P3/P5/build and leaves API CSP/default activation intact", async () => {
  const { bundle } = await built; const access = await createSyntheticAccessFixture(); const assertion = await access.issueAssertion();
  const fixture = await createL4HttpFixture({ assertionVerifier: access.verifier });
  try {
    for (const dependencies of [{}, { workspace: bundle }, { admin: fixture.dependencies.admin!, workspace: bundle }, { ...fixture.dependencies, workspace: { ...bundle, style: { ...bundle.style, path: "/bad.css" } } }]) {
      assert.equal((await createNodeApplicationHandler(TEST_FOUNDATION_CONFIG, dependencies)(request("/staff/", assertion))).status, 503);
    }
    const app = createNodeApplicationHandler(TEST_FOUNDATION_CONFIG, { ...fixture.dependencies, workspace: bundle });
    assert.equal((await app(request("/staff/", assertion))).status, 200);
    assert.equal((await app(request("/staff/", assertion, "GET", "https://public.synthetic.test", "public.synthetic.test"))).status, 404);
    const bootstrap = await app(request("/api/v1/admin/bootstrap", assertion)); assert.equal(bootstrap.status, 200); assert.ok(bootstrap.headers.get("Set-Cookie"));
    assert.match(bootstrap.headers.get("Content-Security-Policy")!, /^sandbox; default-src 'none'/u);
    assert.equal(applicationRouteOwnerForRequest("GET", "/staff/"), "l5-workspace");
    assert.equal(applicationRouteOwnerForRequest("HEAD", bundle.script.path), "l5-workspace");
    assert.equal(applicationRouteOwnerForRequest("POST", "/staff/"), undefined);
  } finally { await fixture.database.close(); }
});

test("L5 Worker asset seam never delegates protected paths or configured admin host to public assets", async () => {
  let appCalls = 0; let publicCalls = 0;
  const app = async () => { appCalls++; return new Response("protected app", { status: 401 }); };
  const assets = { async fetch() { publicCalls++; return new Response("PUBLIC ASSET"); } };
  const handler = createWorkerStaticAssetRequestHandler(app, assets, { expectedAdminHost: host });
  for (const path of ["/staff", "/staff/", "/STAFF/assets/x", "/%73taff/assets/x", "/staff%2fassets/x", "/api/v1/admin/orders"]) {
    assert.equal((await handler(request(path, undefined, "GET", "https://public.synthetic.test", "public.synthetic.test"))).status, 401);
  }
  assert.equal((await handler(request("/"))).status, 401); assert.equal((await handler(request("/public.css"))).status, 401); assert.equal(publicCalls, 0); assert.equal(appCalls, 8);
  assert.equal((await handler(request("/public.css", undefined, "GET", "https://public.synthetic.test", "public.synthetic.test"))).status, 200); assert.equal(publicCalls, 1);
  const defaultSeam = createWorkerStaticAssetRequestHandler(app, assets); await defaultSeam(request("/staff/")); assert.equal(publicCalls, 1);
});

test("L5 central theme supplies visual tokens, responsive primitives and visible keyboard focus without external CSS", async () => {
  const { bundle } = await built; const dom = new JSDOM("<style></style>");
  try {
    dom.window.document.querySelector("style")!.textContent = bundle.style.body;
    const rules = [...dom.window.document.styleSheets[0]!.cssRules] as CSSStyleRule[];
    assert.equal(rules[0]!.selectorText, ":root"); assert.equal(rules[0]!.style.getPropertyValue("--rf-target"), "44px");
    for (const rule of rules.slice(1)) {
      assert.ok(!rule.cssText.includes("@import"));
      for (let i = 0; i < rule.style.length; i++) {
        const value = rule.style.getPropertyValue(rule.style[i]!);
        assert.doesNotMatch(value, /#[a-f\d]{3,8}\b|\b\d+(?:px|rem|em)\b/u, "visual literals live in root tokens only");
      }
    }
    assert.match(bundle.style.body, /:focus-visible/u); assert.match(bundle.style.body, /overflow-x: auto/u); assert.match(bundle.style.body, /flex-wrap: wrap/u);
    assert.doesNotMatch(bundle.style.body, /url\(|@import|animation|transition/iu);
    assert.equal(readFileSync(new URL("../src/admin/theme.css", import.meta.url), "utf8"), bundle.style.body);
  } finally { dom.window.close(); }
});

test("L5 served browser bundle boots native Orders against composed API without dynamic Function or automatic data reads", async () => {
  const { bundle } = await built; const access = await createSyntheticAccessFixture(); let assertion = await access.issueAssertion();
  const fixture = await createL4HttpFixture({ assertionVerifier: access.verifier });
  const app = createNodeApplicationHandler(TEST_FOUNDATION_CONFIG, { ...fixture.dependencies, workspace: bundle });
  const html = await (await app(request("/staff/", assertion))).text(); const js = await (await app(request(bundle.script.path, assertion))).text();
  const dom = new JSDOM(html, { url: `https://${host}/staff/`, runScripts: "outside-only", pretendToBeVisual: true });
  try {
    const order = await fixture.order("cod"); assert.equal(order.response.status, 201);
    let calls = 0; let functionCalls = 0; let loseNextWrite = false; let decisionWrites = 0;
    Object.assign(dom.window, { TextEncoder, TextDecoder, AbortController, Headers, FormData });
    Object.defineProperty(dom.window, "crypto", { value: webcrypto });
    const liveProofs = new Set<string>(); let proofUrls = 0; let proofRevoked = 0;
    dom.window.URL.createObjectURL = (image: Blob) => { assert.equal(image.type, "image/png"); assert.equal(image.size, p6Png().length); const url = `blob:https://${host}/served-proof-${++proofUrls}`; liveProofs.add(url); return url; };
    dom.window.URL.revokeObjectURL = (url: string) => { assert.equal(dom.window.document.querySelector("img"), null); assert.ok(liveProofs.delete(url)); proofRevoked++; };
    dom.window.Function = function () { functionCalls++; throw new Error("Dynamic compilation blocked by test CSP model"); } as unknown as FunctionConstructor;
    dom.window.fetch = async (input, init) => {
      calls++; if (init?.method === "POST" && String(input).includes("/instapay/")) decisionWrites++; const headers = new Headers(init?.headers); assert.equal(headers.has("Cf-Access-Jwt-Assertion"), false);
      headers.set("Host", host); headers.set("Cf-Access-Jwt-Assertion", assertion); if (dom.window.document.cookie) headers.set("Cookie", dom.window.document.cookie);
      if (init?.method === "POST") { headers.set("Origin", `https://${host}`); headers.set("Sec-Fetch-Site", "same-origin"); }
      const response = await app(new Request(`https://${host}${String(input)}`, { ...init, headers }));
      const cookie = response.headers.get("Set-Cookie"); if (cookie) dom.window.document.cookie = cookie;
      if (loseNextWrite && init?.method === "POST") { loseNextWrite = false; throw new Error("synthetic lost response"); } return response;
    };
    dom.window.eval(js); const root = dom.window.document.getElementById("rf-admin-app")!;
    assert.equal(calls, 0); assert.equal(root.querySelector("main")?.getAttribute("data-rf-state"), "idle");
    root.querySelector("button")!.click(); await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "ready");
    assert.equal(calls, 2); assert.ok(root.textContent!.includes(order.receipt.reference)); assert.equal(functionCalls, 0);
    assert.equal(root.querySelectorAll("tbody tr").length, 1); assert.equal(dom.window.document.activeElement, root.querySelector("section"));
    [...root.querySelectorAll("button")].find((button) => button.textContent === "Customers")!.click();
    await waitFor(() => root.querySelector("h1")?.textContent === "Customers" && root.querySelector("main")?.getAttribute("data-rf-state") === "ready");
    assert.equal(root.querySelectorAll("tbody tr").length, 1);
    [...root.querySelectorAll("button")].find((button) => button.textContent?.startsWith("View customer "))!.click();
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "customer_detail");
    assert.match(root.textContent!, /convenience values/); assert.equal(root.querySelector('nav [aria-current="true"]')?.textContent, "Customers");
    [...root.querySelectorAll("button")].find((button) => button.textContent === `View ${order.receipt.reference}`)!.click();
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "detail");
    [...root.querySelectorAll("button")].find((button) => button.textContent === "Record contact")!.click();
    assert.equal(root.querySelector("main")?.getAttribute("data-rf-state"), "review");
    root.querySelector<HTMLInputElement>('[type="checkbox"]')!.checked = true;
    root.querySelector("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "detail");
    assert.ok(root.textContent!.includes("contacted")); assert.equal(functionCalls, 0); assert.equal(calls, 7);
    [...root.querySelectorAll("button")].find((button) => button.textContent === "Analytics")!.click();
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "range"); assert.equal(calls, 7);
    root.querySelector<HTMLInputElement>('[name="from"]')!.value = "2027-04-15";
    root.querySelector<HTMLInputElement>('[name="to"]')!.value = "2027-04-15";
    root.querySelector("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "analytics_ready");
    assert.match(root.textContent!, /EGP 35900\.00/); assert.equal(calls, 8); assert.equal(functionCalls, 0);
    const instapay = await fixture.order("instapay", "synthetic-served-instapay-key-00001"); assert.equal(instapay.response.status, 201);
    await fixture.workflow.submitProof(instapay.receipt.instapay!.proof_upload!.capability, [p6Png()]);
    const objectsBefore = { ...fixture.calls };
    [...root.querySelectorAll("button")].find((button) => button.textContent === "InstaPay review")!.click();
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "ready");
    assert.ok(root.textContent!.includes(instapay.receipt.instapay!.transfer_code!)); assert.equal(calls, 9);
    root.querySelector("select")!.value = "all"; root.querySelector("input")!.value = instapay.receipt.instapay!.transfer_code!;
    root.querySelector("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    await waitFor(() => calls === 10 && root.querySelector("main")?.getAttribute("data-rf-state") === "ready");
    [...root.querySelectorAll("button")].find((button) => button.textContent?.startsWith("View attempt "))!.click();
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "attempt_detail");
    assert.match(root.textContent!, /recorded proof does not establish payment/); assert.equal(root.querySelector("img,a,form"), null); assert.equal(calls, 11); assert.equal(functionCalls, 0); assert.deepEqual(fixture.calls, objectsBefore);
    [...root.querySelectorAll("button")].find((button) => button.textContent === "View private proof")!.click();
    await waitFor(() => liveProofs.size === 1 && root.querySelector("img") !== null);
    assert.equal(calls, 12); assert.equal(fixture.calls.get, objectsBefore.get + 1); assert.equal(proofUrls, 1); assert.equal(functionCalls, 0);
    assert.equal(root.querySelector("img")!.src, [...liveProofs][0]); assert.match(root.querySelector("img")!.alt, /not confirmation of payment/);
    [...root.querySelectorAll("button")].find((button) => button.textContent === "Hide private proof")!.click(); assert.equal(liveProofs.size, 0); assert.equal(proofRevoked, 1);
    const click = (label: string) => { const button = [...root.querySelectorAll("button")].find((item) => item.textContent === label); assert.ok(button, label); button.click(); };
    const submit = () => root.querySelector("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    click("Record external payment match"); assert.equal(root.querySelector("textarea,img"), null);
    assert.match(root.textContent!, /external collected-payment records.*EGP 35900\.00/);
    submit(); await new Promise((resolve) => setImmediate(resolve)); assert.equal(decisionWrites, 0);
    root.querySelector<HTMLInputElement>('[name="confirmed"]')!.checked = true; submit();
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "attempt_detail");
    assert.match(root.textContent!, /Payment recorded by an authorized server workflow/); assert.equal(decisionWrites, 1);
    assert.ok(![...root.querySelectorAll("button")].some((item) => item.textContent === "Record external payment match"));
    const rejected = await fixture.order("instapay", "synthetic-served-reject-key-000001"); await fixture.workflow.submitProof(rejected.receipt.instapay!.proof_upload!.capability, [p6Png()]);
    click("Back to InstaPay queue"); await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "ready");
    root.querySelector("select")!.value = "all"; root.querySelector("input")!.value = rejected.receipt.instapay!.transfer_code!; submit();
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "ready");
    [...root.querySelectorAll("button")].find((item) => item.textContent?.startsWith("View attempt "))!.click();
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "attempt_detail");
    click("Reject InstaPay payment"); root.querySelector("textarea")!.value = "No external match";
    root.querySelector<HTMLInputElement>('[name="confirmed"]')!.checked = true; loseNextWrite = true; submit();
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "uncertain");
    assert.equal(decisionWrites, 2); assert.equal(root.querySelector("table,form,img"), null); assert.match(root.textContent!, /latest attempt/);
    const failedCalls = calls; await new Promise((resolve) => setImmediate(resolve)); assert.equal(calls, failedCalls);
    click("Retry connection"); await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "empty");
    root.querySelector("select")!.value = "all"; root.querySelector("input")!.value = rejected.receipt.instapay!.transfer_code!; submit();
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "ready");
    [...root.querySelectorAll("button")].find((item) => item.textContent?.startsWith("View attempt "))!.click();
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "attempt_detail");
    assert.match(root.textContent!, /Payment review rejected/); assert.equal(decisionWrites, 2); assert.equal(functionCalls, 0);
    assert.ok(![...root.querySelectorAll("button")].some((item) => item.textContent === "Reject InstaPay payment"));
    assertion = await access.issueAssertion({ email: "outsider@example.test" });
    [...root.querySelectorAll("button")].find((button) => button.textContent === "View private proof")!.click();
    await waitFor(() => root.querySelector("main")?.getAttribute("data-rf-state") === "denied");
    assert.ok(!root.textContent!.includes(instapay.receipt.reference)); assert.equal(root.querySelector("img,input,select,table"), null); assert.equal(liveProofs.size, 0); assert.equal(proofUrls, 1);
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent("pagehide", { persisted: true })); assert.equal(root.querySelector("main")?.getAttribute("data-rf-state"), "paused");
    const before = calls; dom.window.dispatchEvent(new dom.window.PageTransitionEvent("pageshow", { persisted: true })); assert.equal(calls, before);
  } finally { dom.window.close(); await fixture.database.close(); }
});
