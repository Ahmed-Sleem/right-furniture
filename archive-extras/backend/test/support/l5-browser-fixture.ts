/** Test-only real HTTPS/browser adapter; reuses signed Access and application authority, never a product server. */
import { createNativeHttpsBrowserFixture } from "./native-https-browser.js";
import type { Page } from "playwright-core";
import { deflateSync } from "node:zlib";
import { buildAdminSite } from "../../scripts/build-admin.js";
import { createNodeApplicationHandler } from "../../src/adapters/node.js";
import { TEST_FOUNDATION_CONFIG } from "../../src/config.js";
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
  const access = await createSyntheticAccessFixture(); const fixture = await createL4HttpFixture({ assertionVerifier: access.verifier });
  try {
    const { bundle } = await buildAdminSite(); const app = createNodeApplicationHandler(TEST_FOUNDATION_CONFIG, { ...fixture.dependencies, workspace: bundle });
    const bridge = await createNativeHttpsBrowserFixture({ adminHost: TEST_ADMIN_SECURITY_INPUT.expectedAdminHost,
      ...(options.publicScript === undefined ? {} : { publicHost: TEST_P5_WORKFLOW_INPUT.expectedPublicHost }), assertion: await access.issueAssertion(),
      cleanup: async () => { await fixture.database.close(); },
      fetch: async (request) => {
        const method = request.method; const relative = new URL(request.url).pathname;
        const publicRequest = options.publicScript !== undefined && request.headers.get("Host") === TEST_P5_WORKFLOW_INPUT.expectedPublicHost;
        let response: Response;
        // Optional native customer fixture shell only; never copied into runtime or used by a production adapter.
        if (publicRequest && method === "GET" && ["/checkout-test/", "/checkout-test/app.js"].includes(relative)) {
          const script = relative === "/checkout-test/app.js";
          response = new Response(script ? options.publicScript : options.publicDocument ?? '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Synthetic checkout test</title><script src="/checkout-test/app.js" defer></script></head><body><a id="open" href="#checkout">Review checkout</a><div id="checkout-root"></div></body></html>', { headers: {
            "Content-Type": script ? "text/javascript" : "text/html; charset=utf-8", "Cache-Control": "no-store",
            "Content-Security-Policy": options.publicCsp ?? "default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self'; style-src-attr 'none'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
          } });
        } else if (publicRequest && method === "GET" && options.publicAsset !== undefined && relative.startsWith("/checkout-test/assets/")) {
          response = await options.publicAsset(relative) ?? new Response(null, { status: 404 });
        } else response = await app(request);
        return response;
      },
    });
    return { ...bridge, access, fixture, bundle };
  } catch (error) { if (!fixture.database.closed) await fixture.database.close(); throw error; }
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
