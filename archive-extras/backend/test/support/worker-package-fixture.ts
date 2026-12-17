/** Test-only unchanged bundled workerd + TCP PGlite + synthetic external authorities. No product injection. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { resolve } from "node:path";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { Miniflare, convertV4MiniflareOptions, Response as MiniflareResponse } from "miniflare";
import type { buildWorkerPackage } from "../../scripts/build-worker.js";
import { createMigratedSyntheticDatabase } from "./pglite.js";
import { createSyntheticAccessFixture } from "./access-fixtures.js";
import { input, host, adminHost, adminInput } from "./worker-bound-fixtures.js";

/** Node bridge loses Host/Origin; restore intended transport headers inside a native service call, not product code. */
export function workerPackageRequestDriver(compatibilityDate: string) {
  return { name: "synthetic-request-driver", modules: [{ type: "ESModule" as const, path: "driver.js", contents: `export default {fetch(request,env){const headers=new Headers(request.headers);headers.set("Host",headers.get("X-Test-Host")||new URL(request.url).host);headers.delete("X-Test-Host");if(headers.has("X-Test-Origin")){headers.set("Origin",headers.get("X-Test-Origin"));headers.delete("X-Test-Origin");}return env.APPLICATION.fetch(new Request(request,{headers}));}}` }], compatibilityDate, serviceBindings: { APPLICATION: "right-furniture" } };
}

export async function createWorkerPackageFixture(built: Awaited<ReturnType<typeof buildWorkerPackage>>, schedule?: string) {
  const database = await createMigratedSyntheticDatabase();
  // PGlite is single-connection; sequential stories only. This is not real PostgreSQL pooling/roles/concurrency proof.
  const sql = new PGLiteSocketServer({ db: database, host: "127.0.0.1", port: 0, maxConnections: 1 });
  const calls = { jwks: 0, verify: 0 }; const controls = { verify: "allow" };
  const unexpectedOutbound: string[] = [];
  const errors: string[] = []; const logs: string[] = [];
  sql.addEventListener("error", () => errors.push("Synthetic SQL socket failed."));
  let mf: Miniflare | undefined; let closed = false;
  async function close() {
    if (closed) return; closed = true;
    const failures: unknown[] = [];
    for (const cleanup of [async () => { await mf?.dispose(); }, async () => { await sql.stop(); }, async () => { await database.close(); }]) {
      try { await cleanup(); } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures, "Packaged fixture cleanup failed.");
  }
  try {
    const access = await createSyntheticAccessFixture(adminInput);
    const value = await input(); const { p4, p5, sitekey, instapayInstructions } = value;
    await sql.start();
    const local = new URL(`postgresql://${sql.getServerConn()}`); local.username = "rf_app"; local.password = crypto.randomUUID(); local.pathname = "/template1";
    const config = JSON.parse(await readFile(resolve(import.meta.dirname, "../../wrangler.jsonc"), "utf8"));
    const { ASSETS: _a, RF_PRIVATE_PROOFS: _r, RF_WRITE_RATE_LIMIT: _l, HYPERDRIVE: _h, ...secrets } = value.bindings;
    mf = new Miniflare(convertV4MiniflareOptions({ workers: [workerPackageRequestDriver(config.compatibility_date), {
      name: "right-furniture", modules: [{ type: "ESModule", path: "entry.js", contents: await readFile(built.scriptPath, "utf8") }],
      compatibilityDate: config.compatibility_date, compatibilityFlags: config.compatibility_flags,
      bindings: JSON.parse(JSON.stringify({ ...value.source, ...secrets, RF_APPLICATION_INPUT: JSON.stringify({ p4, p5, sitekey, instapayInstructions }), ...(schedule === undefined ? {} : { RF_PROOF_RECONCILIATION: schedule }) })) as Record<string, string>,
      hyperdrives: { HYPERDRIVE: local.toString() },
      r2Buckets: ["RF_PRIVATE_PROOFS"], ratelimits: { RF_WRITE_RATE_LIMIT: { namespace_id: "1", simple: { limit: 1000, period: 60 } } },
      assets: { directory: built.publicRoot, binding: "ASSETS", run_worker_first: true, routerConfig: { has_user_worker: true }, assetConfig: { html_handling: "none", not_found_handling: "none" } },
      outboundService: async (request) => {
        if (request.url === adminInput.accessJwksUrl && request.method === "GET") {
          calls.jwks++; return MiniflareResponse.json(access.jwks);
        }
        if (request.url === "https://challenges.cloudflare.com/turnstile/v0/siteverify" && request.method === "POST") {
          calls.verify++; if (controls.verify === "redirect") return new MiniflareResponse(null, { status: 302, headers: { Location: "https://never-follow.synthetic.test/" } });
          const form = await request.formData();
          assert.equal(form.get("secret"), value.bindings.RF_TURNSTILE_SECRET);
          const token = form.get("response");
          assert.ok(token === "synthetic-order-provider-token" || token === "synthetic-proof-provider-token");
          return MiniflareResponse.json({ success: controls.verify === "allow", hostname: host, action: token === "synthetic-proof-provider-token" ? "instapay_proof" : "checkout_order" });
        }
        unexpectedOutbound.push(new URL(request.url).origin); return new MiniflareResponse(null, { status: 503 });
      },
    }], handleStructuredLogs: (log) => { logs.push(log.message); } }));
    const worker = await mf.getWorker("synthetic-request-driver");
    async function fetch(request: Request): Promise<Response> {
      const headers = new Headers(request.headers); headers.set("X-Test-Host", headers.get("Host") ?? new URL(request.url).host);
      if (headers.has("Origin")) { headers.set("X-Test-Origin", headers.get("Origin")!); headers.delete("Origin"); }
      const response = await worker.fetch(request.url, { method: request.method, headers: Object.fromEntries(headers), redirect: "manual",
        ...(["GET", "HEAD"].includes(request.method) ? {} : { body: new Uint8Array(await request.arrayBuffer()) }) });
      return new Response(response.body as unknown as ReadableStream<Uint8Array> | null, { status: response.status, headers: Object.fromEntries(response.headers) });
    }
    const application = await mf.getWorker("right-furniture");
    const proofs = await mf.getR2Bucket("RF_PRIVATE_PROOFS", "right-furniture");
    async function scheduled() {
      // pg.end() can resolve before this Node TCP emulator handles its deferred close event.
      // Keep sequential scheduled stories sequential at the test server too: do not lift
      // maxConnections or retry product work to hide its connection-limit rejection.
      const deadline = Date.now() + 5000;
      while (sql.getStats().activeConnections !== 0) {
        assert.ok(Date.now() < deadline, "Previous synthetic SQL socket must fully retire.");
        await setImmediate();
      }
      return await application.scheduled({ scheduledTime: new Date("2099-01-01"), cron: "untrusted-transport-only" });
    }
    return { database, access, calls, controls, errors, unexpectedOutbound, fetch, close, sql, host, adminHost, scheduled, proofs, logs };
  } catch (error) { await close(); throw error; }
}
