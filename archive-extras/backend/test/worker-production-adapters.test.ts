import assert from "node:assert/strict";
import test from "node:test";

import {
  TURNSTILE_SITEVERIFY_ENDPOINT,
  createHyperdrivePgDatabaseAdapter,
  createR2PrivateObjectStore,
  createTurnstileSiteverifyAdapter,
  createWorkerStaticAssetRequestHandler,
  type WorkerPgClient,
  type WorkerPgClientFactory,
} from "../src/adapters/worker-production.js";

function recordingPgFactory(events: string[]): WorkerPgClientFactory {
  return {
    create(connectionString: string): WorkerPgClient {
      assert.equal(connectionString, "synthetic-hyperdrive-only");
      events.push("create");
      return {
        async connect(): Promise<void> { events.push("connect"); },
        async query<Row extends Record<string, unknown>>(statement: string): Promise<{ readonly rows: readonly Row[] }> {
          events.push(statement);
          return { rows: [{ statement }] as unknown as readonly Row[] };
        },
        async end(): Promise<void> { events.push("end"); },
      };
    },
  };
}

test("L2 Hyperdrive pg adapter creates a request-scoped client and closes it after query, exec, commit, or rollback", async () => {
  const events: string[] = [];
  const database = createHyperdrivePgDatabaseAdapter({ connectionString: "synthetic-hyperdrive-only" }, recordingPgFactory(events));

  const queryResult = await database.query<{ readonly statement: string }>("SELECT synthetic");
  assert.deepEqual(queryResult.rows, [{ statement: "SELECT synthetic" }]);
  await database.exec("SET LOCAL synthetic = 'yes'");
  const transactionResult = await database.withTransaction(async (client) => {
    await client.exec("INSERT synthetic");
    return "committed";
  });
  assert.equal(transactionResult, "committed");
  await assert.rejects(
    async () => await database.withTransaction(async (client) => {
      await client.exec("UPDATE synthetic");
      throw new Error("synthetic transaction failure");
    }),
    /synthetic transaction failure/,
  );

  assert.deepEqual(events, [
    "create", "connect", "SELECT synthetic", "end",
    "create", "connect", "SET LOCAL synthetic = 'yes'", "end",
    "create", "connect", "BEGIN;", "INSERT synthetic", "COMMIT;", "end",
    "create", "connect", "BEGIN;", "UPDATE synthetic", "ROLLBACK;", "end",
  ]);
  assert.equal(database.transport, "worker-hyperdrive-pg");
});

test("L2 R2 adapter exposes P6 private create-once/fence/read behavior and fails closed for malformed stored metadata", async () => {
  const stored = new Map<string, { readonly bytes: Uint8Array; readonly contentType?: string | undefined }>();
  const bucket = {
    async put(key: string, value: Uint8Array, options?: { readonly httpMetadata?: { readonly contentType?: string }; readonly onlyIf?: { readonly etagDoesNotMatch: string } }): Promise<object | null> {
      if (options?.onlyIf?.etagDoesNotMatch === "*" && stored.has(key)) return null;
      stored.set(key, { bytes: new Uint8Array(value), contentType: options?.httpMetadata?.contentType });
      return {};
    },
    async get(key: string): Promise<{ readonly httpMetadata?: { readonly contentType?: string }; readonly size: number; readonly body: ReadableStream<Uint8Array> } | undefined> {
      const value = stored.get(key);
      return value === undefined ? undefined : {
        ...(value.contentType === undefined ? {} : { httpMetadata: { contentType: value.contentType } }),
        size: value.bytes.byteLength,
        body: new Response(new Uint8Array(value.bytes)).body!,
      };
    },
    async delete(key: string): Promise<void> { stored.delete(key); },
  };
  const store = createR2PrivateObjectStore(bucket);

  await store.put({ objectKey: "opaque-key", bytes: new Uint8Array([1, 2, 3]), mediaType: "image/png" });
  assert.deepEqual(await store.get("opaque-key"), { bytes: new Uint8Array([1, 2, 3]), mediaType: "image/png" });
  stored.set("malformed", { bytes: new Uint8Array([9]), contentType: "text/plain" });
  assert.equal(await store.get("malformed"), undefined);
  await store.delete("opaque-key");
  assert.equal(await store.get("opaque-key"), undefined);
});

test("L2 Turnstile adapter posts only the token and injected secret to Siteverify and fails closed for invalid or unavailable results", async () => {
  let requestCount = 0;
  const adapter = createTurnstileSiteverifyAdapter("synthetic-turnstile-secret", async (input, init) => {
    requestCount += 1;
    assert.equal(input, TURNSTILE_SITEVERIFY_ENDPOINT);
    assert.equal(init?.method, "POST");
    assert.equal(init?.redirect, "error");
    assert.ok(init?.signal instanceof AbortSignal);
    assert.ok(init?.body instanceof FormData);
    assert.equal((init?.body as FormData).get("secret"), "synthetic-turnstile-secret");
    assert.equal((init?.body as FormData).get("response"), "synthetic-token");
    return Response.json({ success: true, action: "checkout_order", hostname: "www.synthetic-shop.test" });
  });

  assert.deepEqual(
    await adapter.verify({ token: "synthetic-token", expectedAction: "checkout_order", expectedHostname: "www.synthetic-shop.test" }),
    { success: true, action: "checkout_order", hostname: "www.synthetic-shop.test" },
  );
  assert.deepEqual(
    await adapter.verify({ token: "x".repeat(2049), expectedAction: "checkout_order", expectedHostname: "www.synthetic-shop.test" }),
    { success: false, action: undefined, hostname: undefined },
  );
  assert.equal(requestCount, 1);

  const unavailable = createTurnstileSiteverifyAdapter("synthetic-turnstile-secret", async () => new Response("unavailable", { status: 503 }));
  assert.deepEqual(
    await unavailable.verify({ token: "synthetic-token", expectedAction: "checkout_order", expectedHostname: "www.synthetic-shop.test" }),
    { success: false, action: undefined, hostname: undefined },
  );
});

test("L2 static-asset seam delegates only non-API paths while one application handler retains API authority", async () => {
  const seen: string[] = [];
  const handler = createWorkerStaticAssetRequestHandler(
    async (request) => {
      seen.push(`application:${new URL(request.url).pathname}`);
      return new Response("application");
    },
    {
      async fetch(request): Promise<Response> {
        const url = request instanceof Request ? request.url : String(request);
        seen.push(`asset:${new URL(url).pathname}`);
        return new Response("asset");
      },
    },
  );

  assert.equal(await (await handler(new Request("https://www.synthetic-shop.test/api/v1/health"))).text(), "application");
  assert.equal(await (await handler(new Request("https://www.synthetic-shop.test/checkout"))).text(), "asset");
  assert.deepEqual(seen, ["application:/api/v1/health", "asset:/checkout"]);
});
