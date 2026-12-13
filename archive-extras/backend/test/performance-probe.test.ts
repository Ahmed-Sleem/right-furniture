/** Deterministic lab math/config validity plus real unchanged-package diagnostic; no timing pass thresholds. */
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { labCls, installLabProbe, readLabProbe, LAB_PROFILES, type LabEntry } from "./support/performance-probe.js";
import { measurePerformance } from "../scripts/measure-performance.js";

test("lab CLS uses the largest session window, excludes recent input and keeps exact gap/duration boundaries", () => {
  const shifts: LabEntry[] = [
    { startTime: 0, value: .01 }, { startTime: 999, value: .02 },
    { startTime: 1100, value: 50, hadRecentInput: true },
    { startTime: 1999, value: .04 }, { startTime: 2000, value: .01 },
    ...[2900, 3800, 4700].map((startTime) => ({ startTime, value: .01 })),
    { startTime: 6999, value: .08 },
  ];
  assert.equal(labCls(shifts), .08);
  assert.equal(labCls([0, 900, 1800, 2700, 3600, 4500, 4999].map((startTime) => ({ startTime, value: 1 }))), 7);
  assert.equal(labCls([0, 900, 1800, 2700, 3600, 4500, 5000].map((startTime) => ({ startTime, value: 1 }))), 6);
  assert.equal(labCls([]), 0);
  for (const value of [-1, NaN, Infinity, undefined]) assert.throws(() => labCls([{ startTime: 0, ...(value === undefined ? {} : { value }) }]));
  for (const startTime of [-1, NaN, Infinity]) assert.throws(() => labCls([{ startTime, value: 0 }]));
  assert.throws(() => labCls([{ startTime: 1, value: 0 }, { startTime: 0, value: 0 }]));
});

test("measurement installs reviewed native network/CPU settings without routing or disabling within-load cache reuse", async () => {
  for (const profile of LAB_PROFILES) {
    const calls: unknown[] = []; let initialized = false;
    const page = { context: () => ({ newCDPSession: async () => ({ send: async (method: string, args?: unknown) => { calls.push([method, args]); } }) }), addInitScript: async () => { initialized = true; } } as unknown as Page;
    await installLabProbe(page, profile);
    assert.equal(initialized, true);
    assert.deepEqual(calls, [["Network.enable", undefined], ["Network.setCacheDisabled", { cacheDisabled: false }],
      ["Network.emulateNetworkConditionsByRule", { offline: false, matchedNetworkConditions: [{ urlPattern: "", latency: profile.latency, downloadThroughput: profile.downloadThroughput, uploadThroughput: profile.uploadThroughput }] }],
      ["Emulation.setCPUThrottlingRate", { rate: profile.cpu }]]);
  }
  assert.deepEqual(LAB_PROFILES.map((p) => [p.name, p.width, p.height, p.latency, p.downloadThroughput, p.cpu]), [["desktop", 1280, 900, 40, 1250000, 1], ["narrow", 390, 844, 150, 200000, 4]]);
});

test("missing/unsupported/hidden LCP never becomes a fabricated zero; absent sampled interaction remains null, not INP", async () => {
  const valid = { supported: ["largest-contentful-paint", "layout-shift", "longtask", "event"], lcp: [{ startTime: 123, size: 10, element: "img", path: null }], shifts: [], tasks: [{ startTime: 20, duration: 70 }], events: [{ startTime: 0, duration: 1000, interactionId: 0 }, { startTime: 1, duration: 72, interactionId: 5 }, { startTime: 2, duration: 80, interactionId: 5 }], resources: [], visible: "visible" };
  const fake = (value: unknown) => ({ evaluate: async () => value }) as unknown as Page;
  const summary = await readLabProbe(fake(valid)); assert.equal(summary.sampledInteractionMaxMs, 80); assert.equal(summary.longTaskTotalMs, 70); assert.equal(summary.latestLcp.startTime, 123);
  assert.equal((await readLabProbe(fake({ ...valid, events: [] }))).sampledInteractionMaxMs, null);
  for (const value of [{ ...valid, lcp: [] }, { ...valid, visible: "hidden" }, { ...valid, supported: [] }]) await assert.rejects(readLabProbe(fake(value)), assert.AssertionError);
});

test("actual unchanged package exposes native LCP/CLS/longtask/event observations and lazy browse/cart under both lab profiles", { timeout: 180000 }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), "rf-performance-check-"));
  try {
    const output = join(temporary, "report.json"); const report = await measurePerformance(output, 1);
    assert.equal(report.kind, "local-lab-not-field-vitals"); assert.equal(report.cacheDisabledDuringLoad, false); assert.equal(report.realCloudCacheOrCpu, false);
    assert.match(report.packageSha256, /^[a-f0-9]{64}$/u); assert.equal(report.samples.length, 2);
    assert.deepEqual(JSON.parse(await readFile(output, "utf8")), report);
    for (const sample of report.samples) {
      assert.ok(sample.readyMs > 0); assert.ok(sample.landing.latestLcp.startTime > 0); assert.ok(sample.landing.latestLcp.element.length > 0);
      assert.ok(sample.landing.resources.length > 0); assert.ok(sample.landing.resources.every((r) => Number.isFinite(r.bytes) && r.bytes >= 0));
      assert.ok(sample.interaction.resources.length >= sample.landing.resources.length);
      assert.ok(!sample.landing.resources.some((r) => /three-bundle|\.glb$|\.usdz$|turnstile/u.test(r.path)));
      for (const name of ["right-sofa", "flick", "couchy", "ety", "tri"]) {
        const path = `/assets/intro/product-cutouts/${name}.webp`;
        assert.equal(sample.landing.requestedPaths.filter((requested) => requested === path).length, 1, `Exactly one real ${name} request, not merely one completed timing`);
        assert.equal(sample.landing.resources.filter((resource) => resource.path === path && resource.initiator === "img" && resource.bytes > 0).length, 1, `Exactly one completed image transfer per cutout: ${name}`);
      }
    }
  } finally { await rm(temporary, { recursive: true, force: true }); }
});
