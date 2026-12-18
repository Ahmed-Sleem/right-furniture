/** Real unchanged package/CSP; only image/font transport failures are synthetic. No elapsed-time budget. */
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildWorkerPackage } from "../scripts/build-worker.js";
import { createWorkerPackageFixture } from "./support/worker-package-fixture.js";
import { createNativeHttpsBrowserFixture } from "./support/native-https-browser.js";
import { host, adminHost } from "./support/worker-bound-fixtures.js";
import { installLabProbe, readLabProbe, LAB_PROFILES } from "./support/performance-probe.js";

interface IntroState { ready: boolean; current: number; count: number; ids: string[]; activeId: string; layout: { visualTop: number; renderedBottom: number; stageTop: number; stageBottom: number }[] }
interface IntroHost { __RF_INTRO: { getState: () => IntroState } }

test("intro readiness keeps decorative words measurable but unpainted until decoded layout, then preserves navigation and motion", { timeout: 180000 }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), "rf-intro-readiness-"));
  try {
    const built = await buildWorkerPackage(join(temporary, "package"));
    const application = await createWorkerPackageFixture(built);
    let release: () => void = () => {}; let pending = Promise.resolve(); let failed = false;
    const native = await createNativeHttpsBrowserFixture({ adminHost, publicHost: host, assertion: "", cleanup: application.close,
      fetch: async (request) => {
        const path = new URL(request.url).pathname;
        if (path.includes("/intro/product-cutouts/")) { await pending; if (failed && path.endsWith("/flick.webp")) return new Response(null, { status: 404 }); }
        if (failed && path.endsWith(".woff2")) return new Response(null, { status: 404 });
        return await application.fetch(request);
      },
    });
    try {
      for (const [width, motion, failure] of [[1280, "no-preference", false], [390, "reduce", false], [390, "no-preference", true]] as const) {
        failed = failure; pending = new Promise<void>((resolve) => { release = resolve; });
        const context = await native.browser.newContext({ viewport: { width, height: 900 }, ignoreHTTPSErrors: true, reducedMotion: motion, serviceWorkers: "block" });
        try {
          const page = await context.newPage(); page.setDefaultTimeout(20000); const errors: string[] = []; const paths: string[] = []; const foreign: string[] = []; const cutoutCache: string[] = [];
          page.on("response", (response) => { if (new URL(response.url()).pathname.includes("/intro/product-cutouts/") && response.status() === 200) cutoutCache.push(response.headers()["cache-control"] ?? "missing"); });
          page.on("pageerror", (error) => errors.push(error.message));
          page.on("request", (request) => { const url = new URL(request.url()); paths.push(url.pathname); if (url.origin !== `https://${host}`) foreign.push(url.origin); });
          const cdp = await installLabProbe(page, LAB_PROFILES[0]!);
          assert.equal((await page.goto(`https://${host}/`, { waitUntil: "domcontentloaded" }))?.status(), 200);
          assert.equal(await page.locator('link[rel="preload"][href*="/product-cutouts/"]').count(), 0, "Cutout preload hints must not compete with their actual decoded image consumers");
          assert.deepEqual(await page.locator('link[rel="preload"][as="image"]').evaluateAll((links) => links.map((link) => link.getAttribute("href")).sort()), ["assets/brand/logo-dark.svg", "assets/brand/logo.svg"], "Preserve both existing brand preload hints");
          await page.waitForFunction(() => Boolean((window as unknown as IntroHost).__RF_INTRO));
          assert.equal(await page.evaluate(() => (window as unknown as IntroHost).__RF_INTRO.getState().ready), false, "Held cutouts must keep original decoded readiness pending");
          const before = await page.locator(".rf-cutout-word").evaluateAll((words) => words.map((word) => ({ visibility: getComputedStyle(word).visibility, display: getComputedStyle(word).display, width: word.getBoundingClientRect().width, hidden: word.getAttribute("aria-hidden") })));
          assert.equal(before.length, 5);
          assert.ok(before.every((word) => word.visibility === "hidden" && word.display === "flex" && word.width > 0 && word.hidden === "true"), "Unready decorative words must be unpainted, not removed from measurable layout");
          assert.equal(await page.locator(".rf-cutout-controls").evaluate((node) => getComputedStyle(node).visibility), "visible", "Do not hide useful controls or the whole intro");
          await page.keyboard.press("ArrowRight");
          assert.equal(await page.evaluate(() => (window as unknown as IntroHost).__RF_INTRO.getState().current), 0, "Loading intro must not navigate before measured readiness");
          release();
          await page.waitForFunction(() => (window as unknown as IntroHost).__RF_INTRO.getState().ready && !document.body.classList.contains("ld"));
          await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
          const observed = await readLabProbe(page);
          assert.ok(!observed.shifts.some((entry) => entry.sources?.some((source) => source.includes("rf-cutout-word"))), "No initially unmeasured word may contribute a layout shift");
          assert.deepEqual(cutoutCache, Array(failure ? 4 : 5).fill("no-store"), "Canonical cutouts must retain the existing no-store policy, not mask duplicate hints with cache relaxation");
          const state = await page.evaluate(() => (window as unknown as IntroHost).__RF_INTRO.getState());
          assert.deepEqual(state.ids, ["right-sofa", "flick", "couchy", "ety", "tri"]); assert.equal(state.count, 5);
          for (const image of await page.locator(".rf-cutout-picture img").evaluateAll((images) => images.map((image) => ({ complete: (image as HTMLImageElement).complete, width: (image as HTMLImageElement).naturalWidth })))) {
            assert.equal(image.complete, true); if (!failure) assert.ok(image.width > 0);
          }
          if (failure) {
            assert.equal(await page.locator('.rf-cutout-picture img[src$="/flick.webp"]').evaluate((node) => (node as HTMLImageElement).naturalWidth), 0, "The failed-image case must actually exercise the existing decode rejection path");
            assert.equal(await page.evaluate(() => [...document.fonts].some((font) => font.status === "error")), true, "The font-failure case must not silently use loaded fonts");
          }
          await page.locator(".rf-cutout-next").focus(); // Existing focus pause prevents autoplay during explicit navigation.
          const initial = await page.evaluate(() => (window as unknown as IntroHost).__RF_INTRO.getState().current);
          for (let current = 1; current <= 5; current++) {
            await page.keyboard.press("ArrowRight");
            assert.equal(await page.evaluate(() => (window as unknown as IntroHost).__RF_INTRO.getState().current), (initial + current) % 5);
            assert.deepEqual(await page.locator(".rf-cutout-word").evaluateAll((words) => words.map((word) => getComputedStyle(word).visibility)), Array(5).fill("visible"), "Ready incoming AND outgoing words retain their letter transitions");
          }
          const duration = await page.locator(".rf-cutout-word.is-active b").first().evaluate((node) => getComputedStyle(node).transitionDuration);
          assert.equal(duration, motion === "reduce" ? "0s" : "1.25s");
          await page.keyboard.press("ArrowLeft");
          assert.equal(await page.evaluate(() => (window as unknown as IntroHost).__RF_INTRO.getState().current), (initial + 4) % 5);
          await page.locator("#gd .pa-main").first().click();
          const modalCurrent = await page.evaluate(() => (window as unknown as IntroHost).__RF_INTRO.getState().current);
          await page.keyboard.press("ArrowRight");
          assert.equal(await page.evaluate(() => (window as unknown as IntroHost).__RF_INTRO.getState().current), modalCurrent, "Product modal owns keyboard; intro must not advance behind it");
          await page.locator("#ov .cl").click();
          await page.waitForFunction(() => !document.getElementById("ov")?.classList.contains("show"));
          await page.locator("#sbtn2").click(); await page.locator("#sin2").focus();
          const inputCurrent = await page.evaluate(() => (window as unknown as IntroHost).__RF_INTRO.getState().current);
          await page.keyboard.press("ArrowRight");
          assert.equal(await page.evaluate(() => (window as unknown as IntroHost).__RF_INTRO.getState().current), inputCurrent, "Text editing must not navigate intro");
          await page.keyboard.press("Escape");
          await page.locator(".rf-cutout-next").focus(); // Do not let the input guard mask the checkout guard.
          // Synthetic visual-state guard only; actual checkout/provider journeys have separate packaged tests.
          await page.evaluate(() => document.body.classList.add("cop"));
          const checkoutCurrent = await page.evaluate(() => (window as unknown as IntroHost).__RF_INTRO.getState().current);
          await page.keyboard.press("ArrowLeft");
          assert.equal(await page.evaluate(() => (window as unknown as IntroHost).__RF_INTRO.getState().current), checkoutCurrent, "Checkout owns keyboard; intro must not advance behind it");
          await page.evaluate(() => document.body.classList.remove("cop"));
          await page.evaluate(() => scrollTo(0, 0));
          await page.locator(".rf-cutout-next").focus();
          for (const viewport of [{ width, height: 900 }, { width: 844, height: 390 }]) {
            await page.setViewportSize(viewport);
            await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
            const resized = await page.evaluate(() => ({ height: document.getElementById("intro")!.clientHeight, geometry: (window as unknown as IntroHost).__RF_INTRO.getState().layout }));
            assert.ok(resized.geometry.every((entry) => entry.stageTop >= 0 && entry.stageBottom <= resized.height), "Resize must refresh measured safe bounds for the current viewport, not retain an old valid layout");
            await page.waitForFunction(() => (window as unknown as IntroHost).__RF_INTRO.getState().layout.every((entry) => entry.visualTop >= entry.stageTop - 1 && entry.renderedBottom <= entry.stageBottom + 1));
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
          }
          await page.setViewportSize({ width, height: 900 });
          await page.screenshot({ path: `/tmp/rf-intro-ready-${width}-${motion}-${failure}.png`, animations: "disabled" });
          assert.ok(!paths.some((path) => /three-bundle|\.glb$|\.usdz$|turnstile/u.test(path)));
          assert.deepEqual(errors, []); assert.deepEqual(foreign, []); assert.deepEqual(native.errors, []); assert.deepEqual(application.unexpectedOutbound, []);
          assert.equal(application.calls.verify, 0); assert.equal(application.calls.jwks, 0); await cdp.detach();
        } finally { release(); await context.close(); }
      }
    } finally { release(); await native.close(); }
  } finally { await rm(temporary, { recursive: true, force: true }); }
});
