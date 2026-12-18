/** Isolated real-browser component acceptance only: synthetic catalogue, no storefront integration or hosted evidence. */
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { createNativeHttpsBrowserFixture } from "./support/native-https-browser.js";

test("leader discovery Chromium CSP keyboard narrow RTL lifecycle and zero external requests", { timeout: 60000 }, async () => {
  const built = await build({ absWorkingDir: import.meta.dirname, stdin: { contents: `
    import { syntheticSnapshot } from './parallel-agent-c/fixtures.ts';
    import { recommendProducts, mountRecommendationList, mountCollectionsBrowser } from '../src/parallel/agent-c-discovery/index.ts';
    const data = syntheticSnapshot(); data.products[0].name.en = 'X'.repeat(240);
    let language = 'en'; const opened = [];
    const options = { onOpenProduct(id) { opened.push(id); } };
    const recs = mountRecommendationList(document, document.getElementById('recs'), data, recommendProducts(data, {}), options);
    const collections = mountCollectionsBrowser(document, document.getElementById('collections'), data, options);
    window.__discoveryTest = {
      opened,
      language(next) { language = next; recs.update(data, recommendProducts(data, {}), next); collections.update(data, next); },
      retire() { const old = document.querySelector('#recs button'); recs.update(data, recommendProducts(data, {}), language); document.getElementById('recs').append(old); old.click(); old.remove(); },
      dispose() { recs.dispose(); collections.dispose(); },
    };
  `, resolveDir: import.meta.dirname, sourcefile: "synthetic-discovery-entry.ts", loader: "ts" }, bundle: true, platform: "browser", format: "iife", target: "es2022", write: false });
  const css = await readFile(new URL("../src/parallel/agent-c-discovery/assets/agent-c-discovery.css", import.meta.url), "utf8");
  const base = await readFile(new URL("../../frontend/styles/base.css", import.meta.url), "utf8");
  const fixture = await createNativeHttpsBrowserFixture({ adminHost: "discovery.synthetic.test", assertion: "", fetch: async (request) => {
    const path = new URL(request.url).pathname;
    const headers = { "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" };
    if (path === "/") return new Response('<!doctype html><html lang="en"><head><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/style.css"></head><body><button id="before">Before</button><div id="collections"></div><button id="after">After</button><div id="recs"></div><script src="/bundle.js"></script></body></html>', { headers: { ...headers, "Content-Type": "text/html" } });
    if (path === "/favicon.svg") return new Response('<svg xmlns="http://www.w3.org/2000/svg"/>', { headers: { ...headers, "Content-Type": "image/svg+xml" } });
    if (path === "/bundle.js") return new Response(built.outputFiles[0]!.text, { headers: { ...headers, "Content-Type": "text/javascript" } });
    if (path === "/style.css") return new Response(base + css, { headers: { ...headers, "Content-Type": "text/css" } });
    return new Response(null, { status: 404 });
  } });
  try {
    const { context } = fixture; const errors: string[] = []; const blocked: string[] = [];
    await context.route("**/*", async (route) => {
      if (new URL(route.request().url()).origin !== "https://discovery.synthetic.test") { blocked.push(route.request().url()); await route.abort(); }
      else await route.continue();
    });
    const page = await context.newPage(); page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => {
      (window as any).__violations = []; (window as any).__storage = [];
      document.addEventListener("securitypolicyviolation", (event) => (window as any).__violations.push(event.violatedDirective));
      for (const key of ["localStorage", "sessionStorage", "indexedDB"]) Object.defineProperty(window, key, { get() { (window as any).__storage.push(key); throw new Error("Discovery must not access storage"); } });
    });
    for (const [width, language] of [[1280, "en"], [360, "ar"]] as const) {
      await page.setViewportSize({ width, height: 900 }); await page.goto("https://discovery.synthetic.test/");
      await page.evaluate((lang) => (window as any).__discoveryTest.language(lang), language);
      const menu = page.locator(".agent-c-menu-trigger"); await menu.click();
      assert.equal(await menu.getAttribute("aria-expanded"), "true");
      assert.equal(await page.locator("#collections .agent-c-menu-panel a").first().evaluate((el) => document.activeElement === el), true);
      await page.keyboard.press("End"); assert.equal(await page.locator(".agent-c-menu-panel a").last().evaluate((el) => document.activeElement === el), true);
      await page.keyboard.press("Escape"); assert.equal(await menu.getAttribute("aria-expanded"), "false"); assert.equal(await menu.evaluate((el) => document.activeElement === el), true);
      await menu.click(); await page.locator("#after").focus(); assert.equal(await menu.getAttribute("aria-expanded"), "false");
      await menu.click(); await page.locator('.agent-c-menu-panel [data-collection-id="living-edit"]').click();
      assert.equal(await page.locator(".agent-c-collection-detail h2").evaluate((el) => document.activeElement === el), true);
      assert.equal(await page.locator('.agent-c-collection-detail [data-product-id="epsilon-lamp"] button').count(), 0);
      await page.locator(".agent-c-back").click(); assert.equal(await menu.evaluate((el) => document.activeElement === el), true);
      assert.equal(await page.locator("#collections .agent-c-collections-menu").getAttribute("dir"), language === "ar" ? "rtl" : "ltr");
      await page.locator("#recs button").first().click(); assert.equal(await page.evaluate(() => (window as any).__discoveryTest.opened.length), 1);
      await page.evaluate(() => (window as any).__discoveryTest.retire()); assert.equal(await page.evaluate(() => (window as any).__discoveryTest.opened.length), 1);
      assert.equal(await page.locator(".agent-c-product-card").evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1 && el.getBoundingClientRect().left >= -1)), true, "long synthetic names must wrap within the viewport");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "no page overflow at narrow widths");
      assert.deepEqual(await page.evaluate(() => (window as any).__violations), []); assert.deepEqual(await page.evaluate(() => (window as any).__storage), []);
      await page.evaluate(() => (window as any).__discoveryTest.dispose()); assert.equal(await page.locator("#collections > *, #recs > *").count(), 0);
    }
    assert.deepEqual(errors, []); assert.deepEqual(blocked, []); assert.deepEqual(fixture.errors, []);
    assert.ok(fixture.wire.every((call) => call.method === "GET" && ["/", "/bundle.js", "/style.css", "/favicon.svg"].includes(call.path) && call.status === 200));
  } finally { await fixture.close(); }
});
