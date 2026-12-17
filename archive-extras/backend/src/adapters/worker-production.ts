import { withinReceiptLifetime } from "../notifications/telegram-receipt-session.js";
import { boundedBytes, cancelHttpResponse } from "../browser/http.js";
import { isAdminSitePath } from "../admin-site/contract.js";
import { normalizeExpectedDnsHost } from "../http-host.js";
import { Client } from "pg";

import type { FutureDatabaseAdapter, SqlExecutor, SqlQueryResult } from "../database-boundary.js";
import { P6_MAX_PROOF_BYTES, isP6ProofMediaType, type P6ProofMediaType } from "../workflows/p6-image.js";
import type { P6PrivateObjectStore } from "../workflows/p6-store.js";
import type { P4TurnstileVerification, P4TurnstileVerifier } from "../workflows/p4-repository.js";
import type {
  WorkerAssetsBinding,
  WorkerHyperdriveBinding,
  WorkerPrivateObjectBinding,
} from "../worker-configuration.js";

export type WorkerRequestHandler = (request: Request) => Promise<Response>;
export type WorkerFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface WorkerPgClient {
  connect(): Promise<void>;
  query<Row extends Record<string, unknown>>(
    statement: string,
    values?: readonly unknown[],
  ): Promise<SqlQueryResult<Row>>;
  end(): Promise<void>;
}

export interface WorkerPgClientFactory {
  create(connectionString: string, timeouts?: typeof WORKER_RECONCILIATION_PG_TIMEOUTS): WorkerPgClient;
}

export const WORKER_RECONCILIATION_PG_TIMEOUTS = Object.freeze({
  connectionTimeoutMillis: 2000, query_timeout: 5000, statement_timeout: 5000,
  lock_timeout: 1000, idle_in_transaction_session_timeout: 5000,
});
function defaultWorkerPgClientFactory(): WorkerPgClientFactory {
  return {
    create(connectionString: string, timeouts): WorkerPgClient {
      if (timeouts !== undefined) {
        const url = new URL(connectionString);
        if (url.searchParams.has("options")) throw new Error("The database session is unavailable.");
        for (const [key, value] of Object.entries(timeouts)) url.searchParams.set(key, String(value));
        connectionString = url.toString();
      }
      const client = new Client({ connectionString, ...timeouts });
      return {
        async connect(): Promise<void> {
          await client.connect();
        },
        async query<Row extends Record<string, unknown>>(
          statement: string,
          values?: readonly unknown[],
        ): Promise<SqlQueryResult<Row>> {
          const result = values === undefined
            ? await client.query(statement)
            : await client.query(statement, [...values]);
          return { rows: result.rows as readonly Row[] };
        },
        async end(): Promise<void> {
          await client.end();
        },
      };
    },
  };
}

function executorFor(client: WorkerPgClient): SqlExecutor {
  return {
    async query<Row extends Record<string, unknown>>(
      statement: string,
      values?: readonly unknown[],
    ): Promise<SqlQueryResult<Row>> {
      return await client.query<Row>(statement, values);
    },
    async exec(script: string): Promise<void> {
      await client.query(script);
    },
  };
}

/**
 * One lazy SQL session per invocation. Repositories own BEGIN/COMMIT/ROLLBACK;
 * passing the per-operation adapter below to them would split that transaction
 * across clients. Construct no global client and perform no I/O without SQL.
 * The executor must not escape the awaited callback/request lifetime.
 */
export function createHyperdrivePgRequestSession(
  hyperdrive: WorkerHyperdriveBinding,
  clients: WorkerPgClientFactory = defaultWorkerPgClientFactory(),
  signal?: AbortSignal,
): <Result>(work: (executor: SqlExecutor) => Promise<Result>) => Promise<Result> {
  const connectionString = hyperdrive.connectionString;
  return async <Result>(work: (executor: SqlExecutor) => Promise<Result>): Promise<Result> => {
    let client: WorkerPgClient | undefined;
    let connecting: Promise<WorkerPgClient> | undefined;
    let closed = false;
    let ending: Promise<void> | undefined;
    function retire(): Promise<void> {
      if (client === undefined) return Promise.resolve();
      ending ??= (async () => { try { await client?.end(); } catch { /* Preserve known outcomes; never log private diagnostics. */ } })();
      return ending;
    }
    const aborted = () => { closed = true; void retire(); };
    signal?.addEventListener("abort", aborted, { once: true });
    function assertActive(): void {
      if (closed || signal?.aborted) throw new Error("The database session is unavailable.");
    }
    async function active(): Promise<WorkerPgClient> {
      assertActive();
      connecting ??= (async () => {
        client = clients.create(connectionString, signal === undefined ? undefined : WORKER_RECONCILIATION_PG_TIMEOUTS);
        await client.connect();
        return client;
      })();
      const connected = await connecting;
      assertActive();
      return connected;
    }
    const executor: SqlExecutor = {
      async query<Row extends Record<string, unknown>>(statement: string, values?: readonly unknown[]): Promise<SqlQueryResult<Row>> {
        const connected = await active(); assertActive();
        // A late native result (including COMMIT) is uncertain, never authority to continue work after abort.
        const result = await connected.query<Row>(statement, values);
        assertActive(); return result;
      },
      async exec(script: string): Promise<void> { const connected = await active(); assertActive(); await connected.query(script); assertActive(); },
    };
    try { const result = await work(executor); assertActive(); return result; }
    finally {
      closed = true;
      // A cleanup failure cannot replace a known committed receipt or mask the
      // original transaction failure. The Worker invocation also owns cleanup.
      signal?.removeEventListener("abort", aborted);
      await retire();
    }
  };
}

/**
 * Creates a `pg` adapter over a Hyperdrive capability. It creates and ends one
 * client per operation/transaction; Hyperdrive, rather than global Worker
 * state, owns the underlying connection pool. No connection is opened until a
 * caller invokes an adapter method.
 */
export function createHyperdrivePgDatabaseAdapter(
  hyperdrive: WorkerHyperdriveBinding,
  clients: WorkerPgClientFactory = defaultWorkerPgClientFactory(),
): FutureDatabaseAdapter {
  const useClient = async <Result>(work: (client: WorkerPgClient) => Promise<Result>): Promise<Result> => {
    const client = clients.create(hyperdrive.connectionString);
    try {
      await client.connect();
      return await work(client);
    } finally {
      await client.end();
    }
  };

  return {
    transport: "worker-hyperdrive-pg",
    async query<Row extends Record<string, unknown>>(
      statement: string,
      values?: readonly unknown[],
    ): Promise<SqlQueryResult<Row>> {
      return await useClient(async (client) => await client.query<Row>(statement, values));
    },
    async exec(script: string): Promise<void> {
      await useClient(async (client) => {
        await client.query(script);
      });
    },
    async withTransaction<Result>(work: (client: SqlExecutor) => Promise<Result>): Promise<Result> {
      return await useClient(async (client) => {
        const executor = executorFor(client);
        await executor.exec("BEGIN;");
        try {
          const result = await work(executor);
          await executor.exec("COMMIT;");
          return result;
        } catch (error) {
          try {
            await executor.exec("ROLLBACK;");
          } catch {
            // Preserve the original work failure; the caller already cannot use
            // this transaction, and the request-scoped client is still closed.
          }
          throw error;
        }
      });
    },
  };
}

/** One total upstream deadline, including body reads; an ignored AbortSignal cannot hold the caller. */
export const WORKER_UPSTREAM_TIMEOUT_MS = 10_000;
export const SITEVERIFY_RESPONSE_LIMIT = 16 * 1024;
async function withUpstreamDeadline<Result>(work: (signal: AbortSignal) => Promise<Result>, parent?: AbortSignal): Promise<Result> {
  return await withinReceiptLifetime(parent ?? new AbortController().signal, work, WORKER_UPSTREAM_TIMEOUT_MS);
}

/**
 * Adapts private R2 to create-once P6 storage and durable same-key missing-upload fencing.
 * It intentionally does not expose object enumeration, URL generation, signed
 * browser delivery, bucket credentials, or any browser-facing storage operation.
 */
const PROOF_FENCE_MEDIA_TYPE = "application/x-rf-proof-fence";
export function createR2PrivateObjectStore(bucket: WorkerPrivateObjectBinding, invocationSignal?: AbortSignal): P6PrivateObjectStore {
  function assertActive(): void { invocationSignal?.throwIfAborted(); }
  return {
    async put(input): Promise<void> {
      await withUpstreamDeadline(async () => {
        assertActive();
        const result = await bucket.put(input.objectKey, input.bytes, {
          httpMetadata: { contentType: input.mediaType }, onlyIf: { etagDoesNotMatch: "*" },
        });
        if (result === null || typeof result !== "object" || Array.isArray(result)) throw new Error("The private object is unavailable.");
      }).catch(() => { throw new Error("The private object is unavailable."); });
    },
    async fenceMissing(objectKey: string): Promise<boolean> {
      return await withUpstreamDeadline(async (signal) => {
        assertActive();
        const result = await bucket.put(objectKey, new Uint8Array(0), {
          httpMetadata: { contentType: PROOF_FENCE_MEDIA_TYPE }, onlyIf: { etagDoesNotMatch: "*" },
        });
        if (signal.aborted || invocationSignal?.aborted) throw new Error("The private object is unavailable.");
        if (result !== null && (typeof result !== "object" || Array.isArray(result))) throw new Error("The private object is unavailable.");
        if (result !== null) return true;
        // Never trust a negative read after a competing put; recognize only our durable marker.
        const object = await bucket.get(objectKey);
        if (object == null) return false;
        void cancelHttpResponse(new Response(object.body));
        return !signal.aborted && !invocationSignal?.aborted && object.size === 0 && object.httpMetadata?.contentType === PROOF_FENCE_MEDIA_TYPE;
      }).catch(() => { throw new Error("The private object is unavailable."); });
    },
    async get(objectKey: string): Promise<{ readonly bytes: Uint8Array; readonly mediaType: P6ProofMediaType } | undefined> {
      return await withUpstreamDeadline(async (signal) => {
        assertActive();
        const object = await bucket.get(objectKey);
        if (object == null) return undefined;
        const response = new Response(object.body);
        if (signal.aborted || invocationSignal?.aborted) { void cancelHttpResponse(response); throw new Error("The private object is unavailable."); }
        if (!isP6ProofMediaType(object.httpMetadata?.contentType)) { void cancelHttpResponse(response); return undefined; }
        if (!Number.isSafeInteger(object.size) || object.size < 1 || object.size > P6_MAX_PROOF_BYTES) {
          void cancelHttpResponse(response); throw new Error("The private object is unavailable.");
        }
        const bytes = await boundedBytes(response, invocationSignal === undefined ? signal : AbortSignal.any([signal, invocationSignal]), P6_MAX_PROOF_BYTES);
        if (bytes.byteLength !== object.size) throw new Error("The private object is unavailable.");
        return { bytes, mediaType: object.httpMetadata.contentType };
      }).catch(() => { throw new Error("The private object is unavailable."); });
    },
    async delete(objectKey: string): Promise<void> {
      assertActive();
      await bucket.delete(objectKey);
    },
  };
}

export const TURNSTILE_SITEVERIFY_ENDPOINT = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

function failedTurnstileVerification(): P4TurnstileVerification {
  return { success: false, action: undefined, hostname: undefined };
}

function turnstileVerification(value: unknown): P4TurnstileVerification {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return failedTurnstileVerification();
  const response = value as Record<string, unknown>;
  const success = response.success === true;
  const action = typeof response.action === "string" ? response.action : undefined;
  const hostname = typeof response.hostname === "string" ? response.hostname : undefined;
  return success && action !== undefined && hostname !== undefined
    ? { success, action, hostname }
    : failedTurnstileVerification();
}

/**
 * Returns the narrow injected verifier P4/P5 already consume. The secret only
 * reaches Cloudflare's server-side Siteverify form body and is never returned,
 * logged, or read from ambient configuration by this module.
 */
export function createTurnstileSiteverifyAdapter(
  secret: string,
  request: WorkerFetch = fetch,
): P4TurnstileVerifier {
  if (secret.trim().length === 0) {
    throw new Error("Turnstile Siteverify requires a non-empty secret binding.");
  }

  return {
    async verify(input): Promise<P4TurnstileVerification> {
      if (input.signal?.aborted || input.token.length === 0 || input.token.length > 2048) return failedTurnstileVerification();
      const body = new FormData();
      body.set("secret", secret);
      body.set("response", input.token);
      try {
        return await withUpstreamDeadline(async (signal) => {
          const response = await request(TURNSTILE_SITEVERIFY_ENDPOINT, { method: "POST", body, redirect: "error", signal });
          if (signal.aborted || response.redirected || response.status !== 200
            || response.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
            void cancelHttpResponse(response); return failedTurnstileVerification();
          }
          const bytes = await boundedBytes(response, signal, SITEVERIFY_RESPONSE_LIMIT);
          return turnstileVerification(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown);
        }, input.signal);
      } catch {
        return failedTurnstileVerification();
      }
    },
  };
}

/**
 * One-Worker static asset routing seam. A later Worker configuration must run
 * Worker code first for protected paths/hosts and APIs. This handler reserves
 * the staff namespace and configured admin host; only public non-API requests
 * delegate to ASSETS. Private generated code never belongs in that asset store.
 */
export function createWorkerStaticAssetRequestHandler(
  application: WorkerRequestHandler,
  assets: WorkerAssetsBinding,
  options: { readonly expectedAdminHost?: string } = {},
): WorkerRequestHandler {
  const adminHost = options.expectedAdminHost === undefined ? undefined : normalizeExpectedDnsHost(options.expectedAdminHost, "Admin asset host");
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    return url.pathname.startsWith("/api/") || isAdminSitePath(url.pathname) || (adminHost !== undefined && url.hostname.toLowerCase() === adminHost)
      ? await application(request) : await assets.fetch(request);
  };
}
