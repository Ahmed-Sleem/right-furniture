import assert from "node:assert/strict";
import test from "node:test";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { build } from "esbuild";
import { applyAgentAD1Migrations } from "../support/d1.js";
import { parseP5OrderSubmission } from "../../src/workflows/p5-validation.js";

interface InspectorTarget { readonly id: string; readonly webSocketDebuggerUrl: string }
interface HeapUsage { readonly usedSize: number; readonly totalSize: number }
interface ProfileNode { readonly id: number; readonly callFrame: { readonly functionName: string } }
interface Profile {
  readonly nodes: readonly ProfileNode[];
  readonly samples?: readonly number[];
  readonly timeDeltas?: readonly number[];
}
interface PendingCall {
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason: unknown) => void;
}

async function profiler(mf: Miniflare) {
  const base = (await mf.getInspectorURL()).href.replace("ws:", "http:");
  const targets = await fetch(new URL("/json/list", base)).then((response) => response.json()) as InspectorTarget[];
  const target = targets.find((entry) => entry.id === "core:user:");
  assert.ok(target, "local user isolate inspector exists");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener("open", () => resolve(), { once: true });
    ws.addEventListener("error", (event) => reject(event), { once: true });
  });
  const pending = new Map<number, PendingCall>();
  let id = 0;
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data)) as { id: number; error?: unknown; result?: unknown };
    const waiter = pending.get(message.id);
    if (waiter) {
      pending.delete(message.id);
      if (message.error !== undefined) waiter.reject(new Error(JSON.stringify(message.error)));
      else waiter.resolve(message.result);
    }
  });
  function send<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const next = ++id;
      pending.set(next, { resolve: resolve as (value: unknown) => void, reject });
      ws.send(JSON.stringify({ id: next, method, params }));
    });
  }
  await send("Profiler.enable");
  await send("Profiler.setSamplingInterval", { interval: 100 });
  await send("Runtime.enable");
  return {
    async measure<T>(action: () => Promise<T>) {
      const heapBefore = await send<HeapUsage>("Runtime.getHeapUsage");
      await send("Profiler.start");
      const start = performance.now();
      const result = await action();
      const wall = performance.now() - start;
      const { profile } = await send<{ profile: Profile }>("Profiler.stop");
      const heapAfter = await send<HeapUsage>("Runtime.getHeapUsage");
      const nodes = new Map(profile.nodes.map((node) => [node.id, node.callFrame.functionName]));
      const samples = profile.samples ?? [];
      const deltas = profile.timeDeltas ?? [];
      let active = 0;
      let idle = 0;
      for (let index = 0; index < samples.length; index += 1) {
        const name = nodes.get(samples[index]!);
        const delta = deltas[index] ?? 0;
        if (name === "(idle)" || name === "(program)") idle += delta;
        else active += delta;
      }
      return {
        result,
        timing: {
          wallMs: Number(wall.toFixed(2)), sampledActiveMs: Number((active / 1000).toFixed(2)),
          excludedIdleProgramMs: Number((idle / 1000).toFixed(2)),
          heapUsedBefore: heapBefore.usedSize, heapUsedAfter: heapAfter.usedSize,
          heapDelta: heapAfter.usedSize - heapBefore.usedSize,
        },
      };
    },
    close() { ws.close(); },
  };
}

interface ResourceStats { batches: number; statements: number; queries: number; maxBindings: number; totalBindings: number }
interface CreateResponse {
  readonly orderId: string; readonly lineCount: number; readonly totalPiastres: number; readonly stats: ResourceStats;
}
interface DetailResponse {
  readonly detail: { readonly lines: readonly unknown[]; readonly totalPiastres: number };
  readonly stats: ResourceStats;
}

// `response.json()` is unknown under the runtime DOM types used by this backend.
function json<T>(response: { json(): Promise<unknown> }): Promise<T> {
  return response.json() as Promise<T>;
}

function rawSubmission() {
  return {
    quote_token: "q".repeat(32), catalog_version: "completion-catalog-v1",
    items: Array.from({ length: 30 }, (_, index) => ({ product_id: `product-${index + 1}`, variant_id: "standard", quantity: 1 })),
    governorate_city: "Cairo", district: "Maadi", address: "12 Synthetic Street, Maadi",
    name: "Completion Customer", primary_mobile: "010 1234 5678", email: "completion@example.test",
    spare_mobiles: [], delivery_notes: "Synthetic", payment_method: "cod", turnstile_token: "t".repeat(32),
  };
}

test("native maximum order has measured local workerd resource and serialization evidence", async (t) => {
  const compiled = await build({
    entryPoints: [fileURLToPath(new URL("../support/agent-a-resource-worker.ts", import.meta.url))],
    bundle: true, write: false, format: "esm", platform: "neutral",
    external: ["node:buffer", "cloudflare:workers"], logLevel: "silent",
  });
  const script = compiled.outputFiles[0]?.text;
  assert.ok(script, "resource Worker bundle was generated");
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script, compatibilityDate: "2026-11-29",
    compatibilityFlags: ["nodejs_compat"], d1Databases: ["BUSINESS"], inspectorPort: 0,
  }));
  let cpu: Awaited<ReturnType<typeof profiler>> | undefined;
  try {
    const db = await mf.getD1Database("BUSINESS");
    await applyAgentAD1Migrations(db);
    cpu = await profiler(mf);
    const value = parseP5OrderSubmission(rawSubmission());
    const verifiedQuote = {
      catalogVersion: value.catalogVersion, items: value.items,
      expiresAt: new Date(Date.parse("2027-09-01T09:00:00.000Z") + 300_000).toISOString(),
    };
    const warmup = await cpu.measure(async () => {
      const response = await mf.dispatchFetch("http://local/order", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create", submission: value, verifiedQuote,
          key: `resource-warmup-${"w".repeat(32)}`, requestId: `rf_${"w".repeat(32)}`,
        }),
      });
      assert.equal(response.status, 200);
      return await json<CreateResponse>(response);
    });
    const create = await cpu.measure(async () => {
      const response = await mf.dispatchFetch("http://local/order", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create", submission: value, verifiedQuote,
          key: `resource-${"k".repeat(32)}`, requestId: `rf_${"r".repeat(32)}`,
        }),
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("Cache-Control"), "no-store");
      return await json<CreateResponse>(response);
    });
    assert.equal(create.result.lineCount, 30);
    assert.equal(create.result.totalPiastres, 3_100_435);
    assert.equal(create.result.stats.batches, 1);
    assert.ok(create.result.stats.queries <= 50, JSON.stringify(create.result.stats));
    assert.ok(create.result.stats.maxBindings <= 100, JSON.stringify(create.result.stats));
    const detail = await cpu.measure(async () => {
      const response = await mf.dispatchFetch("http://local/order", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "detail", orderId: create.result.orderId }),
      });
      assert.equal(response.status, 200);
      return await json<DetailResponse>(response);
    });
    assert.equal(detail.result.detail.lines.length, 30);
    assert.equal(detail.result.detail.totalPiastres, 3_100_435);
    assert.ok(detail.result.stats.queries <= 50, JSON.stringify(detail.result.stats));
    assert.ok(detail.result.stats.maxBindings <= 100);
    assert.ok(Number.isFinite(create.timing.sampledActiveMs));
    assert.ok(Number.isFinite(detail.timing.sampledActiveMs));
    const summarize = (measurement: { timing: unknown; result: CreateResponse | DetailResponse }) => ({
      timing: measurement.timing, stats: measurement.result.stats,
    });
    t.diagnostic(JSON.stringify({
      environment: "LOCAL pinned Miniflare/workerd + emulated D1; synthetic maximum cart; NOT hosted CPU/quota acceptance",
      node: process.version,
      warmup: summarize(warmup), create: summarize(create), detail: summarize(detail),
    }, null, 2));
  } finally {
    cpu?.close();
    await mf.dispose();
  }
});
