/** Isolated native cookie/CSRF acceptance for hidden staff wiring; synthetic GitHub and probe route, not A or hosted OAuth. */
import assert from "node:assert/strict";
import test from "node:test";
import { createGithubStaffAdminBoundary } from "../src/adapters/github-staff-admin.js";
import { validateAdminHostSecurityConfig, validateAdminMutationRequest } from "../src/security/admin-security.js";
import { ADMIN_CSRF_COOKIE } from "../src/security/admin-contract.js";
import { STAFF_AUTH_CALLBACK_PATH, STAFF_AUTH_LOGIN_PATH, STAFF_AUTH_LOGOUT_PATH, STAFF_SESSION_COOKIE } from "../src/parallel/agent-b-auth/protocol.js";
import { createNativeHttpsBrowserFixture } from "./support/native-https-browser.js";
import { createLocalStaffD1, createSyntheticGithub, TEST_ADMIN_HOST, TEST_ADMIN_ORIGIN, TEST_STAFF_AUTH_INPUT } from "./parallel-agent-b/support.js";

test("staff boundary Chromium actual auth cookies bootstrap CSRF cross-origin denial and server logout", { timeout: 60000 }, async () => {
  const local = await createLocalStaffD1(); let commands = 0; let providerNavigations = 0;
  const mutation = validateAdminHostSecurityConfig({ expectedAdminHost: TEST_ADMIN_HOST });
  const handler = createGithubStaffAdminBoundary(TEST_STAFF_AUTH_INPUT, local.store, { githubClient: createSyntheticGithub(), registerRoutes(app) {
    app.post("/probe", async (c) => { if (!validateAdminMutationRequest(c.req.raw, mutation).ok) return c.json({ denied: true }, 403); commands++; return c.json({ actor: c.get("actor"), body: await c.req.json() }); });
  } });
  let fixture: Awaited<ReturnType<typeof createNativeHttpsBrowserFixture>> | undefined;
  try {
    // The existing fixture maps both admin and provider hosts to its local TLS server; all other DNS is refused.
    fixture = await createNativeHttpsBrowserFixture({ adminHost: TEST_ADMIN_HOST, publicHost: "github.com", assertion: "", cleanup: () => local.dispose(), fetch: async (request) => {
      const url = new URL(request.url);
      if (url.origin === "https://github.com" && url.pathname === "/login/oauth/authorize") {
        providerNavigations++;
        return new Response(null, { status: 302, headers: { Location: `${TEST_ADMIN_ORIGIN}${STAFF_AUTH_CALLBACK_PATH}?code=synthetic-browser-code&state=${encodeURIComponent(url.searchParams.get("state")!)}` } });
      }
      if (new URL(request.url).pathname === "/fixture") return new Response('<!doctype html><html><head><link rel="icon" href="/favicon.ico"></head><body>Test-only browser transport document, no business UI.</body></html>', { headers: { "Content-Type": "text/html", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; img-src 'self'; connect-src 'self' https://admin.synthetic.test; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } });
      if (new URL(request.url).pathname === "/favicon.ico") return new Response(null, { status: 204 });
      return handler(request);
    } });
    const context = fixture.context; const external: string[] = [];
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (![TEST_ADMIN_ORIGIN, "https://github.com"].includes(url.origin)) { external.push(url.origin); await route.abort(); return; }
      await route.continue();
    });
    const page = await context.newPage(); const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${TEST_ADMIN_ORIGIN}${STAFF_AUTH_LOGIN_PATH}`); assert.equal(providerNavigations, 1);
    const cookies = await context.cookies(); const session = cookies.find((cookie) => cookie.name === STAFF_SESSION_COOKIE);
    assert.ok(session, "actual OAuth callback must issue the browser session cookie"); assert.equal(session.httpOnly, true); assert.equal(session.secure, true); assert.equal(session.sameSite, "Lax"); assert.equal(session.path, "/");
    await page.goto(`${TEST_ADMIN_ORIGIN}/fixture`);
    const readBootstrap = () => page.evaluate(async () => { const response = await fetch("/api/v1/admin/bootstrap"); return { status: response.status, cache: response.headers.get("Cache-Control"), body: await response.json() }; });
    const boot = await readBootstrap(); assert.equal(boot.status, 200); assert.equal(boot.cache, "no-store"); assert.match(boot.body.data.actor.id, /^github:/u);
    const documentCookies = await page.evaluate(() => document.cookie); assert.ok(documentCookies.includes(`${ADMIN_CSRF_COOKIE}=`)); assert.equal(documentCookies.includes(STAFF_SESSION_COOKIE), false);
    const post = (path: string, invalid = false) => page.evaluate(async ({ path, invalid }) => {
      const csrf = document.cookie.split("; ").find((part) => part.startsWith("__Host-rf-csrf="))!.split("=")[1]!;
      const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "X-RF-CSRF": invalid ? "x".repeat(32) : csrf }, body: "{}" }); return { status: response.status, body: await response.json() };
    }, { path, invalid });
    assert.equal((await post("/probe", true)).status, 403); assert.equal(commands, 0);
    const accepted = await post("/probe"); assert.equal(accepted.status, 200); assert.equal(commands, 1); assert.equal(accepted.body.actor.actorId, boot.body.data.actor.id);
    await page.goto("https://github.com/fixture");
    const cross = await page.evaluate(async () => { try { await fetch("https://admin.synthetic.test/probe", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", "X-RF-CSRF": "x".repeat(32) }, body: "{}" }); return "unexpected"; } catch { return "blocked"; } });
    assert.equal(cross, "blocked"); assert.equal(commands, 1);
    await page.goto(`${TEST_ADMIN_ORIGIN}/fixture`); assert.equal((await readBootstrap()).status, 200);
    assert.equal((await post(STAFF_AUTH_LOGOUT_PATH)).status, 200); assert.equal((await readBootstrap()).status, 401);
    assert.equal((await context.cookies()).some((cookie) => cookie.name === STAFF_SESSION_COOKIE), false);
    // Replay the actual previously issued cookie through Chromium; Node APIRequestContext does not use Chromium's local DNS rules.
    await context.addCookies([session]);
    assert.equal((await readBootstrap()).status, 401, "logout must revoke the server session, not only clear the browser cookie");
    await context.clearCookies({ name: STAFF_SESSION_COOKIE });
    assert.deepEqual(external, []); assert.deepEqual(errors, []); assert.deepEqual(fixture.errors, []);
    assert.ok(fixture.wire.some((call) => call.path === "/probe" && call.method === "POST" && call.hasCsrf && call.hasCookie && call.status === 200));
  } finally { if (fixture) await fixture.close(); else await local.dispose(); }
});
