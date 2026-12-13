/** Test-only real HTTPS/browser adapter; reuses signed Access and application authority, never a product server. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { chromium as playwright, type Browser, type Page } from "playwright-core";
import { fileURLToPath } from "node:url";
import chromium, { inflate } from "@sparticuz/chromium";
import { deflateSync } from "node:zlib";
import { buildAdminSite } from "../../scripts/build-admin.js";
import { createNodeApplicationHandler } from "../../src/adapters/node.js";
import { TEST_FOUNDATION_CONFIG } from "../../src/config.js";
import { ADMIN_CSRF_HEADER } from "../../src/security/admin-contract.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./access-fixtures.js";
import { createL4HttpFixture } from "./l4-http-fixtures.js";
import { TEST_P5_WORKFLOW_INPUT } from "./p5-fixtures.js";

export const L5_BROWSER_ORIGIN = `https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`;

/** A tiny, complete RGBA PNG with real zlib data/CRCs, not a malware/codec/re-encoding service. */
export function l5BrowserPng(): Uint8Array<ArrayBuffer> {
  const chunk = (type: string, data: Buffer) => {
    const input = Buffer.concat([Buffer.from(type), data]); let crc = 0xffffffff;
    for (const byte of input) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
    const size = Buffer.alloc(4); size.writeUInt32BE(data.length); const checksum = Buffer.alloc(4); checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([size, input, checksum]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(2, 0); header.writeUInt32BE(2, 4); header[8] = 8; header[9] = 6;
  // Two filter-zero rows of two opaque green pixels; no actual receipt/customer data.
  const row = [0, 30, 85, 57, 255, 30, 85, 57, 255];
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.from([...row, ...row]))), chunk("IEND", Buffer.alloc(0))]));
}

export async function createL5BrowserFixture(options: { readonly publicScript?: string; readonly publicDocument?: string; readonly publicCsp?: string; readonly publicAsset?: (path: string) => Promise<Response | undefined> } = {}) {
  assert.equal(process.platform, "linux", "Bundled browser evidence requires Linux x64.");
  assert.equal(process.arch, "x64", "Bundled browser evidence requires Linux x64.");
  const access = await createSyntheticAccessFixture(); const fixture = await createL4HttpFixture({ assertionVerifier: access.verifier });
  const { bundle } = await buildAdminSite(); const app = createNodeApplicationHandler(TEST_FOUNDATION_CONFIG, { ...fixture.dependencies, workspace: bundle });
  const temporary = await mkdtemp(join(tmpdir(), "rf-l5-browser-")); let browser: Browser | undefined;
  const controls = { delayNextMutation: undefined as Promise<void> | undefined, assertion: await access.issueAssertion(), loseNextMutation: undefined as "before_headers" | "partial_body" | undefined };
  const wire: { method: string; path: string; status: number; hasCsrf: boolean; hasCookie: boolean }[] = [];
  const errors: string[] = [];
  const lifecycle: { event: string; persisted: boolean; images: number; active: number; state: string | null }[] = [];
  const server = createServer();
  async function close() {
    const failures: unknown[] = [];
    for (const cleanup of [
      async () => { await browser?.close(); },
      async () => { server.closeAllConnections(); if (server.listening) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); },
      async () => { await fixture.database.close(); },
      async () => { await rm(temporary, { recursive: true, force: true }); },
    ]) { try { await cleanup(); } catch (error) { failures.push(error); } }
    if (failures.length > 0) throw new AggregateError(failures, "Browser test resource cleanup failed.");
  }
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(temporary, "key.pem"), "-out", join(temporary, "cert.pem"), "-days", "1", "-subj", "/CN=admin.synthetic.test"], { stdio: "ignore" });
    server.setSecureContext({ key: await readFile(join(temporary, "key.pem")), cert: await readFile(join(temporary, "cert.pem")) });
    server.on("request", (incoming, outgoing) => { void (async () => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
      // Models the trusted edge only: client cannot choose/assert an identity. No URL/Origin/CSRF rewriting.
      headers.delete("Cf-Access-Jwt-Assertion"); headers.set("Cf-Access-Jwt-Assertion", controls.assertion);
      const chunks: Buffer[] = []; let bytes = 0;
      for await (const part of incoming) { bytes += part.length; if (bytes > 16 * 1024) throw new Error("Test bridge body bound exceeded."); chunks.push(part); }
      const eventProbe = new URL(`${L5_BROWSER_ORIGIN}${incoming.url ?? "/"}`).searchParams.get("rf_test_lifecycle");
      if (eventProbe !== null) lifecycle.push(JSON.parse(eventProbe));
      const method = incoming.method ?? "GET";
      const publicHost = TEST_P5_WORKFLOW_INPUT.expectedPublicHost;
      const publicRequest = options.publicScript !== undefined && headers.get("Host") === publicHost;
      const requestOrigin = publicRequest ? `https://${publicHost}` : L5_BROWSER_ORIGIN;
      let response: Response;
      // Optional native customer fixture shell only; never copied into runtime or used by a production adapter.
      if (publicRequest && method === "GET" && ["/checkout-test/", "/checkout-test/app.js"].includes(incoming.url ?? "")) {
        const script = incoming.url === "/checkout-test/app.js";
        response = new Response(script ? options.publicScript : options.publicDocument ?? '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Synthetic checkout test</title><script src="/checkout-test/app.js" defer></script></head><body><a id="open" href="#checkout">Review checkout</a><div id="checkout-root"></div></body></html>', { headers: {
          "Content-Type": script ? "text/javascript" : "text/html; charset=utf-8", "Cache-Control": "no-store",
          "Content-Security-Policy": options.publicCsp ?? "default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self'; style-src-attr 'none'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
        } });
      } else if (publicRequest && method === "GET" && options.publicAsset !== undefined && (incoming.url ?? "").startsWith("/checkout-test/assets/")) {
        response = await options.publicAsset(incoming.url!) ?? new Response(null, { status: 404 });
      } else response = await app(new Request(`${requestOrigin}${incoming.url ?? "/"}`, { method, headers, ...(["GET", "HEAD"].includes(method) ? {} : { body: Buffer.concat(chunks) }) }));
      wire.push({ method, path: incoming.url ?? "/", status: response.status, hasCsrf: headers.has(ADMIN_CSRF_HEADER), hasCookie: headers.has("Cookie") });
      if (method === "POST" && controls.delayNextMutation !== undefined) { const delay = controls.delayNextMutation; controls.delayNextMutation = undefined; await delay; }
      if (method === "POST" && controls.loseNextMutation !== undefined) {
        const mode = controls.loseNextMutation; controls.loseNextMutation = undefined;
        if (mode === "before_headers") { outgoing.destroy(); return; }
        const body = Buffer.from(await response.arrayBuffer());
        outgoing.writeHead(response.status, { ...Object.fromEntries(response.headers), "Content-Length": String(body.byteLength) });
        outgoing.write(body.subarray(0, 1)); outgoing.flushHeaders(); setImmediate(() => outgoing.destroy()); return;
      }
      outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(Buffer.from(await response.arrayBuffer()));
    })().catch((error: unknown) => { errors.push(error instanceof Error ? error.message : "Test bridge failed."); outgoing.destroy(); }); });
    server.listen(0, "0.0.0.0"); await once(server, "listening"); const address = server.address(); assert.ok(address && typeof address !== "string");
    // Deliberately do NOT use chromium.args: that bundle disables web security/site isolation.
    const libraries = await inflate(fileURLToPath(new URL("../bin/al2023.tar.br", import.meta.resolve("@sparticuz/chromium"))));
    browser = await playwright.launch({ executablePath: await chromium.executablePath(), headless: true,
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: temporary, TMPDIR: tmpdir(), LD_LIBRARY_PATH: join(libraries, "lib"), FONTCONFIG_PATH: join(tmpdir(), "fonts") },
      ignoreDefaultArgs: ["--disable-back-forward-cache"],
      args: [`--host-resolver-rules=MAP ${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}:443 127.0.0.1:${address.port}, ${options.publicScript === undefined ? "" : `MAP ${TEST_P5_WORKFLOW_INPUT.expectedPublicHost}:443 127.0.0.1:${address.port}, `}MAP * ~NOTFOUND`, "--no-proxy-server", "--enable-automation"] });
    assert.match(browser.version(), /^158\./u, "Pinned real Chromium major must match reviewed tooling.");
    const browserSession = await browser.newBrowserCDPSession();
    const commandLine = await browserSession.send("Browser.getBrowserCommandLine");
    for (const unsafe of ["--disable-web-security", "--allow-running-insecure-content", "--disable-site-isolation-trials"]) assert.ok(!commandLine.arguments.includes(unsafe), `Browser evidence cannot use ${unsafe}.`);
    await browserSession.detach();
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
    context.setDefaultTimeout(8000);
    return { access, fixture, bundle, browser, context, controls, wire, errors, lifecycle, close };
  } catch (error) { await close(); throw error; }
}


/** Observe native APIs/events without mocking them; only counts/state/directives, no proof bytes/URLs/identity. */
export async function observeL5Browser(page: Page) {
  await page.addInitScript(() => {
    const observations = { violations: [] as string[], created: 0, revoked: 0, active: 0 };
    Object.assign(window, { rfBrowserObservations: observations });
    document.addEventListener("securitypolicyviolation", (event) => observations.violations.push(event.effectiveDirective));
    const create = URL.createObjectURL.bind(URL); const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => { const url = create(blob); observations.created++; observations.active++; return url; };
    URL.revokeObjectURL = (url) => { if (document.querySelector("img")) throw new Error("Private image must be removed before native URL revocation."); revoke(url); observations.revoked++; observations.active--; };
    // Register after deferred product handlers; a read-only same-origin keepalive probe survives console/CDP context destruction.
    window.addEventListener("load", () => {
      for (const name of ["pagehide", "pageshow"] as const) window.addEventListener(name, (event) => {
        const record = { event: name, persisted: event.persisted, images: document.querySelectorAll("img").length, active: observations.active, state: document.querySelector("main")?.getAttribute("data-rf-state") ?? null };
        void fetch("/api/v1/health?rf_test_lifecycle=" + encodeURIComponent(JSON.stringify(record)), { keepalive: true, cache: "no-store" }).catch(() => undefined);
      });
    });
  });
}
