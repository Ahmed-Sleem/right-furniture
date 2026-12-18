/** Opt-in local lab diagnostic over the real package; no field telemetry or timing gates in CI. */
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { buildWorkerPackage } from "./build-worker.js";
import { createWorkerPackageFixture } from "../test/support/worker-package-fixture.js";
import { createNativeHttpsBrowserFixture } from "../test/support/native-https-browser.js";
import { host, adminHost } from "../test/support/worker-bound-fixtures.js";
import { LAB_PROFILES, installLabProbe, readLabProbe } from "../test/support/performance-probe.js";

export async function measurePerformance(output: string, runs = 3) {
  assert.ok(Number.isInteger(runs) && runs >= 1 && runs <= 5);
  const temporary = await mkdtemp(join(tmpdir(), "rf-performance-"));
  try {
    const built = await buildWorkerPackage(join(temporary, "package"));
    const application = await createWorkerPackageFixture(built);
    const native = await createNativeHttpsBrowserFixture({ adminHost, publicHost: host, assertion: "", fetch: application.fetch, cleanup: application.close });
    try {
      const samples = [];
      for (const profile of LAB_PROFILES) for (let run = 1; run <= runs; run++) {
        const context = await native.browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: profile.width, height: profile.height }, serviceWorkers: "block", reducedMotion: "no-preference" });
        try {
          const page = await context.newPage(); page.setDefaultTimeout(90000);
          const errors: string[] = []; const outbound: string[] = []; const requestedPaths: string[] = [];
          page.on("pageerror", (error) => { errors.push(error.message); });
          // Routing disables HTTP cache in Playwright, invalidating within-load reuse.
          // The shared browser has DNS deny-by-default; observe foreign attempts without routing.
          page.on("request", (request) => { const url = new URL(request.url()); requestedPaths.push(url.pathname); if (url.origin !== `https://${host}`) outbound.push(url.origin); });
          const cdp = await installLabProbe(page, profile);
          const response = await page.goto(`https://${host}/`, { waitUntil: "domcontentloaded", timeout: 90000 }); assert.equal(response?.status(), 200);
          await page.waitForFunction(() => !document.body.classList.contains("ld") && localStorage.getItem("rf-cart-v2") !== null);
          const readyMs = await page.evaluate(() => performance.now());
          // A fixed measurement window, not a sleep used to make a functional test pass.
          await page.waitForTimeout(2000);
          const landing = { ...await readLabProbe(page), requestedPaths: [...requestedPaths] };
          assert.ok(!landing.requestedPaths.some((path) => /three-bundle|\.glb$|\.usdz$|turnstile/u.test(path)), "3D must stay lazy before interaction.");
          assert.equal(application.calls.verify, 0); assert.equal(application.calls.jwks, 0);
          await page.locator("#sbtn2").click(); await page.locator("#sin2").fill("sofa");
          await page.locator("#searchResults button").first().click();
          await page.locator("#rfAddToCart").click(); await page.locator("#ov .cl").click();
          await page.locator(".ht .cb").click();
          await page.locator("#ci .it").first().waitFor(); await page.waitForTimeout(1000);
          const interaction = { ...await readLabProbe(page), requestedPaths: [...requestedPaths] };
          assert.deepEqual(errors, []); assert.deepEqual(outbound, []); assert.deepEqual(application.unexpectedOutbound, []); assert.deepEqual(native.errors, []);
          const sample = { profile: profile.name, run, readyMs, landing, interaction };
          samples.push(sample); console.info(`${profile.name} run${run}: ready=${Math.round(readyMs)} LCP=${Math.round(landing.latestLcp.startTime)} ${landing.latestLcp.element} CLS=${landing.cls.toFixed(4)} resources=${landing.resources.length} sampledEventMax=${interaction.sampledInteractionMaxMs}`);
          await cdp.detach();
        } finally { await context.close(); }
      }
      const report = { version: 1, kind: "local-lab-not-field-vitals", chromium: native.browser.version(), node: process.version, profiles: LAB_PROFILES, coldBrowserCache: true, cacheDisabledDuringLoad: false, realCloudCacheOrCpu: false, motion: "no-preference", firstViewObservationMs: 2000, packageSha256: createHash("sha256").update(await readFile(built.scriptPath)).digest("hex"), samples };
      await writeFile(output, JSON.stringify(report, null, 2) + "\n"); return report;
    } finally { await native.close(); }
  } finally { await rm(temporary, { recursive: true, force: true }); }
}
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = process.argv[2]; assert.ok(output, "Usage: tsx scripts/measure-performance.ts /tmp/report.json [runs1..5]");
  await measurePerformance(resolve(output), process.argv[3] === undefined ? 3 : Number(process.argv[3]));
}
