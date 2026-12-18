/** Test-only native browser attribution. No runtime telemetry; scripted samples are NOT field Web Vitals/INP. */
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
export interface LabEntry { readonly startTime: number; readonly value?: number; readonly hadRecentInput?: boolean; readonly duration?: number; readonly interactionId?: number; readonly sources?: readonly string[] }
export function labCls(entries: readonly LabEntry[]): number {
  let max = 0; let sum = 0; let first = 0; let last = -Infinity; let observedTime = -Infinity;
  for (const entry of entries) {
    assert.ok(Number.isFinite(entry.startTime) && entry.startTime >= 0);
    assert.ok(typeof entry.value === "number" && Number.isFinite(entry.value) && entry.value >= 0);
    assert.ok(entry.startTime >= observedTime, "Layout shifts must be chronological."); observedTime = entry.startTime;
    if (entry.hadRecentInput) continue;
    if (entry.startTime - last < 1000 && entry.startTime - first < 5000) sum += entry.value;
    else { sum = entry.value; first = entry.startTime; }
    last = entry.startTime; max = Math.max(max, sum);
  }
  return max;
}
export const LAB_PROFILES = Object.freeze([
  Object.freeze({ name: "desktop", width: 1280, height: 900, latency: 40, downloadThroughput: 1250000, uploadThroughput: 125000, cpu: 1 }),
  Object.freeze({ name: "narrow", width: 390, height: 844, latency: 150, downloadThroughput: 200000, uploadThroughput: 93750, cpu: 4 }),
]);
interface LabState {
  readonly lcp: { startTime: number; size: number; element: string; path: string | null }[];
  readonly shifts: LabEntry[];
  readonly tasks: LabEntry[];
  readonly events: LabEntry[];
  readonly supported: readonly string[];
}
export async function installLabProbe(page: Page, profile: typeof LAB_PROFILES[number]) {
  const session = await page.context().newCDPSession(page);
  await session.send("Network.enable"); await session.send("Network.setCacheDisabled", { cacheDisabled: false });
  await session.send("Network.emulateNetworkConditionsByRule", { offline: false, matchedNetworkConditions: [{ urlPattern: "", latency: profile.latency, downloadThroughput: profile.downloadThroughput, uploadThroughput: profile.uploadThroughput }] });
  await session.send("Emulation.setCPUThrottlingRate", { rate: profile.cpu });
  await page.addInitScript(() => {
    const state: LabState = { lcp: [], shifts: [], tasks: [], events: [], supported: PerformanceObserver.supportedEntryTypes };
    (window as unknown as { rfLab: LabState }).rfLab = state;
    for (const type of ["largest-contentful-paint", "layout-shift", "longtask", "event"]) {
      if (!state.supported.includes(type)) continue;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (type === "largest-contentful-paint") {
            const lcp = entry as PerformanceEntry & { size: number; url?: string; element?: Element };
            const element = lcp.element;
            state.lcp.push({ startTime: lcp.startTime, size: lcp.size, element: element ? `${element.parentElement?.className ?? ""}>${element.tagName.toLowerCase()}#${element.id}.${[...element.classList].join(".")}` : "unavailable", path: lcp.url ? new URL(lcp.url, location.href).pathname : null });
          } else if (type === "layout-shift") {
            const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: { node?: Element }[] };
            state.shifts.push({ startTime: shift.startTime, value: shift.value, hadRecentInput: shift.hadRecentInput, sources: (shift.sources ?? []).map(({ node }) => node ? `${node.parentElement?.className ?? ""}>${node.nodeName.toLowerCase()}#${node.id}.${[...(node.classList ?? [])].join(".")}` : "unavailable") });
          } else if (type === "longtask") state.tasks.push({ startTime: entry.startTime, duration: entry.duration });
          else { const event = entry as PerformanceEntry & { interactionId: number }; state.events.push({ startTime: event.startTime, duration: event.duration, interactionId: event.interactionId }); }
        }
      }).observe({ type, buffered: true, ...(type === "event" ? { durationThreshold: 16 } : {}) } as PerformanceObserverInit);
    }
  });
  return session;
}
export async function readLabProbe(page: Page) {
  const observed = await page.evaluate(() => {
    const state = (window as unknown as { rfLab: LabState }).rfLab;
    const resources = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).map((entry) => ({ path: new URL(entry.name, location.href).pathname, initiator: entry.initiatorType, startTime: entry.startTime, duration: entry.duration, bytes: entry.encodedBodySize, transferBytes: entry.transferSize }));
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    return { ...state, resources, navigation: { responseStart: navigation.responseStart, domContentLoaded: navigation.domContentLoadedEventEnd, load: navigation.loadEventEnd }, visible: document.visibilityState, now: performance.now() };
  });
  for (const required of ["largest-contentful-paint", "layout-shift", "longtask", "event"]) assert.ok(observed.supported.includes(required), `Missing browser metric ${required}; do not report false zero.`);
  assert.ok(observed.lcp.length > 0, "LCP must be observed, not invented as zero.");
  assert.equal(observed.visible, "visible");
  const interactionDurations = observed.events.filter((entry) => (entry.interactionId ?? 0) > 0).map((entry) => entry.duration!);
  return { ...observed, cls: labCls(observed.shifts), latestLcp: observed.lcp.at(-1)!, longTaskTotalMs: observed.tasks.reduce((sum, entry) => sum + entry.duration!, 0), sampledInteractionMaxMs: interactionDurations.length === 0 ? null : Math.max(...interactionDurations) };
}
