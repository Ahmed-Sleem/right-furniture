/** Shared test-only native HTTPS/Chromium transport. No application/domain or authentication decisions. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { chromium as playwright, type Browser } from "playwright-core";
import { fileURLToPath } from "node:url";
import chromium, { inflate } from "@sparticuz/chromium";
import { ADMIN_CSRF_HEADER } from "../../src/security/admin-contract.js";

export async function createNativeHttpsBrowserFixture(options: {
  readonly adminHost: string; readonly publicHost?: string; readonly assertion: string;
  readonly fetch: (request: Request) => Promise<Response>;
  readonly cleanup?: () => Promise<void>;
}) {
  assert.equal(process.platform, "linux", "Bundled browser evidence requires Linux x64.");
  assert.equal(process.arch, "x64", "Bundled browser evidence requires Linux x64.");
  const temporary = await mkdtemp(join(tmpdir(), "rf-l5-browser-")); let browser: Browser | undefined;
  const controls = { delayNextMutation: undefined as Promise<void> | undefined, assertion: options.assertion, loseNextMutation: undefined as "before_headers" | "partial_body" | undefined };
  const wire: { method: string; path: string; status: number; hasCsrf: boolean; hasCookie: boolean }[] = [];
  const errors: string[] = [];
  const lifecycle: { event: string; persisted: boolean; images: number; active: number; state: string | null }[] = [];
  const server = createServer(); let closed = false;
  async function close() {
    if (closed) return; closed = true;
    const failures: unknown[] = [];
    for (const cleanup of [
      async () => { await browser?.close(); },
      async () => { server.closeAllConnections(); if (server.listening) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); },
      async () => { await options.cleanup?.(); },
      async () => { await rm(temporary, { recursive: true, force: true }); },
    ]) { try { await cleanup(); } catch (error) { failures.push(error); } }
    if (failures.length > 0) throw new AggregateError(failures, "Browser test resource cleanup failed.");
  }
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(temporary, "key.pem"), "-out", join(temporary, "cert.pem"), "-days", "1", "-subj", `/CN=${options.adminHost}`], { stdio: "ignore" });
    server.setSecureContext({ key: await readFile(join(temporary, "key.pem")), cert: await readFile(join(temporary, "cert.pem")) });
    server.on("request", (incoming, outgoing) => { void (async () => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
      // Models the trusted edge only: client cannot choose/assert an identity. No URL/Origin/CSRF rewriting.
      headers.delete("Cf-Access-Jwt-Assertion"); if (headers.get("Host") === options.adminHost && controls.assertion) headers.set("Cf-Access-Jwt-Assertion", controls.assertion);
      const chunks: Buffer[] = []; let bytes = 0;
      for await (const part of incoming) { bytes += part.length; if (bytes > 3 * 1024 * 1024) throw new Error("Test bridge body bound exceeded."); chunks.push(part); }
      const eventProbe = new URL(`https://${options.adminHost}${incoming.url ?? "/"}`).searchParams.get("rf_test_lifecycle");
      if (eventProbe !== null) lifecycle.push(JSON.parse(eventProbe));
      const method = incoming.method ?? "GET";
      const publicHost = options.publicHost;
      const publicRequest = headers.get("Host") === publicHost;
      const requestOrigin = publicRequest ? `https://${publicHost}` : `https://${options.adminHost}`;
      const response = await options.fetch(new Request(`${requestOrigin}${incoming.url ?? "/"}`, { method, headers, ...(["GET", "HEAD"].includes(method) ? {} : { body: Buffer.concat(chunks) }) }));
      wire.push({ method, path: incoming.url ?? "/", status: response.status, hasCsrf: headers.has(ADMIN_CSRF_HEADER), hasCookie: headers.has("Cookie") });
      if (method === "POST" && controls.delayNextMutation !== undefined) { const delay = controls.delayNextMutation; controls.delayNextMutation = undefined; await delay; }
      if (method === "POST" && controls.loseNextMutation !== undefined) {
        const mode = controls.loseNextMutation; controls.loseNextMutation = undefined;
        if (mode === "before_headers") { outgoing.destroy(); return; }
        const body = Buffer.from(await response.arrayBuffer());
        outgoing.writeHead(response.status, { ...Object.fromEntries(response.headers), "Content-Length": String(body.byteLength) });
        outgoing.write(body.subarray(0, 1)); outgoing.flushHeaders(); setImmediate(() => outgoing.destroy()); return;
      }
      // Fetch Headers iteration folds Set-Cookie; Node must receive separate fields (OAuth emits session + binding clear).
      const responseHeaders: Record<string, string | string[]> = Object.fromEntries(response.headers);
      const responseCookies = response.headers.getSetCookie();
      if (responseCookies.length > 0) responseHeaders["set-cookie"] = responseCookies;
      outgoing.writeHead(response.status, responseHeaders); outgoing.end(Buffer.from(await response.arrayBuffer()));
    })().catch((error: unknown) => { errors.push(error instanceof Error ? error.message : "Test bridge failed."); outgoing.destroy(); }); });
    server.listen(0, "0.0.0.0"); await once(server, "listening"); const address = server.address(); assert.ok(address && typeof address !== "string");
    // Deliberately do NOT use chromium.args: that bundle disables web security/site isolation.
    const libraries = await inflate(fileURLToPath(new URL("../bin/al2023.tar.br", import.meta.resolve("@sparticuz/chromium"))));
    browser = await playwright.launch({ executablePath: await chromium.executablePath(), headless: true,
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: temporary, TMPDIR: tmpdir(), LD_LIBRARY_PATH: join(libraries, "lib"), FONTCONFIG_PATH: join(tmpdir(), "fonts") },
      ignoreDefaultArgs: ["--disable-back-forward-cache"],
      args: [`--host-resolver-rules=MAP ${options.adminHost}:443 127.0.0.1:${address.port}, ${options.publicHost === undefined ? "" : `MAP ${options.publicHost}:443 127.0.0.1:${address.port}, `}MAP * ~NOTFOUND`, "--no-proxy-server", "--enable-automation"] });
    assert.match(browser.version(), /^158\./u, "Pinned real Chromium major must match reviewed tooling.");
    const browserSession = await browser.newBrowserCDPSession();
    const commandLine = await browserSession.send("Browser.getBrowserCommandLine");
    for (const unsafe of ["--disable-web-security", "--allow-running-insecure-content", "--disable-site-isolation-trials"]) assert.ok(!commandLine.arguments.includes(unsafe), `Browser evidence cannot use ${unsafe}.`);
    await browserSession.detach();
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
    context.setDefaultTimeout(8000);
    return { browser, context, controls, wire, errors, lifecycle, close };
  } catch (error) { await close(); throw error; }
}
