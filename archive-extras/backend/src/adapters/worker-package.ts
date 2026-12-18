/** Opt-in packaged Worker: existing application authority plus build-owned documents/public assets. */
import { parseProofReconciliationOptions, logProofReconciliationReport, emptyProofReconciliationReport } from "./worker-proof-reconciliation.js";
import { createBoundWorkerApplication, type BoundWorkerApplicationInput } from "./worker-application.js";
import { publicCheckoutMetadata, type PublicCheckoutConfig } from "../checkout/configuration.js";
import { WORKER_APPLICATION_CONFIG_KEYS, type WorkerApplicationBindings, type WorkerApplicationConfigSource } from "../worker-configuration.js";
import { safeErrorEnvelope } from "../errors.js";
import { requestIdFromHeader } from "../request-id.js";
import { workerAssetSha256 } from "../worker-asset-path.js";
import type { AdminSiteBundle } from "../admin-site/contract.js";

export interface WorkerPackageArtifacts {
  readonly document: string;
  readonly checkoutPath: string;
  readonly workspace: AdminSiteBundle;
  readonly publicCsp: string;
}
export type WorkerPackageEnvironment = WorkerApplicationBindings & WorkerApplicationConfigSource & {
  readonly RF_APPLICATION_INPUT?: string;
  readonly RF_PROOF_RECONCILIATION?: string;
};
export const WORKER_APPLICATION_INPUT_LIMIT = 5 * 1024;
const genericText = "The requested resource is unavailable.";
const checkoutFingerprint = /^\/assets\/checkout\/app-[a-f0-9]{64}\.js$/u;

function publicHeaders(csp: string, cache = "no-store"): Headers {
  return new Headers({ "Cache-Control": cache, "Content-Security-Policy": csp,
    "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
    "Permissions-Policy": "camera=(), geolocation=(), microphone=(), payment=(), xr-spatial-tracking=(self)",
    "Cross-Origin-Resource-Policy": "same-origin", "X-Robots-Tag": "noindex, nofollow, noarchive",
    "Strict-Transport-Security": "max-age=31536000" });
}
function denied(status: number, csp: string, head = false): Response {
  const headers = publicHeaders(csp); headers.set("Content-Type", "text/plain; charset=utf-8");
  return new Response(head ? null : genericText, { status, headers });
}
const failureCsp = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox";

/** Build-owned template and only the existing validated public projection; never serialize application input. */
export function renderWorkerStorefront(template: string, config: PublicCheckoutConfig, checkoutPath: string): string {
  if (!checkoutFingerprint.test(checkoutPath) || template.split("</head>").length !== 2 || template.split("</body>").length !== 2
    || template.includes("rf-checkout-config")) throw new Error("The public document is unavailable.");
  return template.replace("</head>", `${publicCheckoutMetadata(config, config.verification.publicOrigin)}</head>`)
    .replace("</body>", `<script src="${checkoutPath}" defer></script></body>`);
}

function applicationInput(env: WorkerPackageEnvironment, artifacts: WorkerPackageArtifacts): BoundWorkerApplicationInput {
  const raw = env.RF_APPLICATION_INPUT;
  if (typeof raw !== "string" || raw.length > WORKER_APPLICATION_INPUT_LIMIT || new TextEncoder().encode(raw).byteLength > WORKER_APPLICATION_INPUT_LIMIT) throw new Error();
  const parsed: unknown = JSON.parse(raw);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)
    || Object.keys(parsed).sort().join(",") !== "instapayInstructions,p4,p5,sitekey") throw new Error();
  // Domain/config types are not trusted here: the existing complete constructor validates every member.
  const input = parsed as Pick<BoundWorkerApplicationInput, "p4" | "p5" | "sitekey" | "instapayInstructions">;
  const source = Object.fromEntries(WORKER_APPLICATION_CONFIG_KEYS.map((key) => [key, env[key]])) as WorkerApplicationConfigSource;
  return { ...input, source, bindings: env, workspace: artifacts.workspace };
}

/** No runtime/config default, ambient process environment, global SQL client, deployment or testing bypass. */
export function createPackagedWorker(artifacts: WorkerPackageArtifacts): {
  fetch(request: Request, env: WorkerPackageEnvironment): Promise<Response>;
  scheduled(controller: unknown, env: WorkerPackageEnvironment): Promise<void>;
} {
  return {
    async scheduled(_controller, env): Promise<void> {
      try {
        const options = parseProofReconciliationOptions(env.RF_PROOF_RECONCILIATION);
        if (options === undefined) { logProofReconciliationReport(emptyProofReconciliationReport("disabled")); return; }
        const app = createBoundWorkerApplication(applicationInput(env, artifacts));
        logProofReconciliationReport(await app.reconcileProofs(options));
      } catch {
        logProofReconciliationReport(emptyProofReconciliationReport("configuration_error"));
        throw new Error("Proof reconciliation is unavailable.");
      }
    },
    async fetch(request, env): Promise<Response> {
      try {
        const input = applicationInput(env, artifacts);
        const binding = env.ASSETS;
        if (!binding || typeof binding.fetch !== "function") throw new Error();
        // Construct once per invocation; startup validation precedes the first document/asset access.
        const app = createBoundWorkerApplication({ ...input, bindings: { ...env, ASSETS: {
          async fetch(assetRequest): Promise<Response> {
            const current = assetRequest instanceof Request ? assetRequest : new Request(assetRequest);
            const url = new URL(current.url); const head = current.method === "HEAD";
            if (current.method !== "GET" && !head) {
              const response = denied(405, artifacts.publicCsp); response.headers.set("Allow", "GET, HEAD"); return response;
            }
            if (url.pathname === "/" || url.pathname === "/index.html") {
              const html = renderWorkerStorefront(artifacts.document, app.publicCheckout, artifacts.checkoutPath);
              const headers = publicHeaders(artifacts.publicCsp); headers.set("Content-Type", "text/html; charset=utf-8");
              return new Response(head ? null : html, { headers });
            }
            if (url.pathname === "/checkout" || url.pathname === "/checkout.html") {
              const headers = publicHeaders(artifacts.publicCsp); headers.set("Location", `/${url.search}#checkout`);
              return new Response(null, { status: 307, headers });
            }
            // Only canonical public asset paths; no document/dashboard/source/API/encoded fallback.
            if (!/^\/assets\/(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*$/u.test(url.pathname)) return denied(404, artifacts.publicCsp, head);
            const upstream = await binding.fetch(current);
            if (![200, 206, 304].includes(upstream.status)) {
              void upstream.body?.cancel().catch(() => undefined);
              return denied(404, artifacts.publicCsp, head);
            }
            const immutable = workerAssetSha256(url.pathname) !== undefined;
            const headers = publicHeaders(artifacts.publicCsp, immutable ? "public, max-age=31536000, immutable" : "no-store");
            for (const name of ["Content-Type", "Content-Length", "Content-Encoding", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified", "Vary"]) {
              const value = upstream.headers.get(name); if (value !== null) headers.set(name, value);
            }
            if (head) void upstream.body?.cancel().catch(() => undefined);
            return new Response(head ? null : upstream.body, { status: upstream.status, headers });
          },
        } } });
        return await app.fetch(request);
      } catch {
        if (new URL(request.url).pathname.startsWith("/api/")) {
          const requestId = requestIdFromHeader(request.headers.get("X-Request-ID") ?? undefined);
          const headers = publicHeaders(failureCsp); headers.set("X-Request-ID", requestId);
          return Response.json(safeErrorEnvelope("service_unavailable", genericText, requestId), { status: 503, headers });
        }
        return denied(503, failureCsp, request.method === "HEAD");
      }
    },
  };
}
