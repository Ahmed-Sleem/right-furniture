/** Explicit launch composition. Not imported/activated by the default Worker. No ambient configuration. */
import { runProofReconciliation, type ProofReconciliationOptions, type ProofReconciliationReport } from "./worker-proof-reconciliation.js";
import { base64url, type JWTVerifyGetKey } from "jose";
import { createApplicationRequestHandler } from "../composition.js";
import { publicCheckoutConfig, type PublicCheckoutConfig } from "../checkout/configuration.js";
import { validatedAdminSiteBundle, type AdminSiteBundle } from "../admin-site/contract.js";
import { safeErrorEnvelope } from "../errors.js";
import { isExactHttpsHostRequest } from "../http-host.js";
import { requestIdFromHeader } from "../request-id.js";
import { P4_PUBLIC_ROUTE_MANIFEST, P5_PUBLIC_ROUTE_MANIFEST, applicationRouteOwnerForRequest } from "../routes.js";
import { createAccessAssertionVerifier, type AdminSecurityConfigInput } from "../security/admin-security.js";
import type { AdminShellOptions } from "../security/admin-shell.js";
import { validateEnabledWorkerApplicationConfig, WorkerApplicationConfigurationError, type WorkerApplicationConfigSource, type WorkerApplicationBindings } from "../worker-configuration.js";
import { validateP4WorkflowConfig, type P4WorkflowConfigInput } from "../workflows/p4-config.js";
import { P4WorkflowRepository } from "../workflows/p4-repository.js";
import { validateP5WorkflowConfig, type P5WorkflowConfigInput } from "../workflows/p5-config.js";
import { P5OrderRepository } from "../workflows/p5-repository.js";
import { SignedP5QuoteTokens } from "../workflows/p5-signed-quote.js";
import { L4InstapayReceiptService } from "../workflows/l4-instapay-receipt.js";
import { P6ProofCapabilityService } from "../workflows/p6-capability.js";
import { P6ProofRepository } from "../workflows/p6-repository.js";
import { P6ProofWorkflow } from "../workflows/p6-workflow.js";
import { P6_PROOF_ACTION } from "../workflows/p6-proof-contract.js";
import { parseInstapayInstructions } from "../workflows/instapay-instructions.js";
import { applyPublicResponseHeaders } from "../workflows/public-http.js";
import { createHyperdrivePgRequestSession, createR2PrivateObjectStore, createTurnstileSiteverifyAdapter, createWorkerStaticAssetRequestHandler, type WorkerPgClientFactory, type WorkerFetch } from "./worker-production.js";

export interface BoundWorkerApplicationInput {
  readonly source: WorkerApplicationConfigSource;
  readonly bindings: WorkerApplicationBindings;
  readonly p4: P4WorkflowConfigInput;
  readonly p5: P5WorkflowConfigInput;
  readonly workspace: AdminSiteBundle;
  readonly sitekey: string;
  readonly instapayInstructions: unknown;
}
/** Infrastructure seams for local verification; never serialized or selectable through browser/configuration. */
export interface BoundWorkerInfrastructure {
  readonly pgClients?: WorkerPgClientFactory;
  readonly fetch?: WorkerFetch;
  readonly accessKeyResolver?: JWTVerifyGetKey;
  readonly onSafeRequestLog?: AdminShellOptions["onSafeRequestLog"];
}
const unavailable = () => new WorkerApplicationConfigurationError("The complete Worker application configuration is unavailable.");
function signingKey(value: unknown): Uint8Array<ArrayBuffer> {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{43,86}$/u.test(value)) throw unavailable();
  const bytes = base64url.decode(value);
  if (bytes.byteLength < 32 || bytes.byteLength > 64 || base64url.encode(bytes) !== value) throw unavailable();
  return new Uint8Array(bytes);
}
function errorResponse(request: Request, status: 404 | 429 | 503): Response {
  const requestId = requestIdFromHeader(request.headers.get("X-Request-ID") ?? undefined);
  const headers = new Headers({ "X-Request-ID": requestId }); applyPublicResponseHeaders(headers);
  const code = status === 404 ? "not_found" : status === 429 ? "too_many_requests" : "service_unavailable";
  return Response.json(safeErrorEnvelope(code, "The request could not be accepted.", requestId), { status, headers });
}
// Official dummy credentials are public test values, not secrets. Production must not accept them.
const TEST_SITEKEYS = new Set(["1x00000000000000000000AA", "2x00000000000000000000AB", "1x00000000000000000000BB", "2x00000000000000000000BB", "3x00000000000000000000FF"]);
const TEST_SECRETS = new Set(["1x0000000000000000000000000000000AA", "2x0000000000000000000000000000000AA", "3x0000000000000000000000000000000AA"]);

/** All startup validation precedes any I/O or handler exposure. Call only after separate deployment authorization. */
export function createBoundWorkerApplication(input: BoundWorkerApplicationInput, infrastructure: BoundWorkerInfrastructure = {}): {
  readonly fetch: (request: Request) => Promise<Response>;
  readonly publicCheckout: PublicCheckoutConfig;
  readonly reconcileProofs: (options: ProofReconciliationOptions) => Promise<ProofReconciliationReport>;
} {
  try {
    const config = validateEnabledWorkerApplicationConfig(input.source);
    const p4Input = structuredClone(input.p4); const p5Input = structuredClone(input.p5);
    const p4 = validateP4WorkflowConfig(p4Input); const p5 = validateP5WorkflowConfig(p5Input);
    const workspace = validatedAdminSiteBundle(input.workspace);
    const instructions = parseInstapayInstructions(input.instapayInstructions);
    if (p4.expectedPublicHost !== config.publicHost || p5.expectedPublicHost !== config.publicHost
      || p4.expectedTurnstileHostname !== config.turnstileHostname || p5.expectedTurnstileHostname !== config.turnstileHostname
      || p4.consultationTurnstileAction !== config.consultationTurnstileAction || p4.newsletterTurnstileAction !== config.newsletterTurnstileAction
      || p5.orderTurnstileAction !== config.orderTurnstileAction || p5.catalog.version !== config.catalogVersion
      || new Set([config.consultationTurnstileAction, config.newsletterTurnstileAction, config.orderTurnstileAction, P6_PROOF_ACTION]).size !== 4
      || [...p4.allowedProductIds].some((id) => ![...p5.catalog.lines.values()].some((line) => line.productId === id))) throw unavailable();
    const publicCheckout = publicCheckoutConfig({ version: 1, paymentMethods: ["cod", "instapay"], verification: {
      enabled: true, publicOrigin: p5.expectedPublicOrigin, sitekey: input.sitekey, orderAction: config.orderTurnstileAction,
    } }, p5.expectedPublicOrigin);
    const bindings = input.bindings;
    const quoteKey = signingKey(bindings.RF_QUOTE_SIGNING_KEY); const proofKey = signingKey(bindings.RF_PROOF_SIGNING_KEY);
    if (bindings.RF_QUOTE_SIGNING_KEY === bindings.RF_PROOF_SIGNING_KEY) throw unavailable();
    const secret = bindings.RF_TURNSTILE_SECRET;
    if (typeof secret !== "string" || !/^[A-Za-z0-9_-]{20,256}$/u.test(secret)
      || (config.runtimeEnvironment === "production" && (TEST_SITEKEYS.has(publicCheckout.verification.sitekey) || TEST_SECRETS.has(secret)))) throw unavailable();
    const connectionString = bindings.HYPERDRIVE?.connectionString;
    if (typeof connectionString !== "string" || connectionString.length > 8192 || /[\u0000-\u0020\u007f]/u.test(connectionString)) throw unavailable();
    const databaseUrl = new URL(connectionString);
    if (!["postgres:", "postgresql:"].includes(databaseUrl.protocol) || !databaseUrl.hostname || databaseUrl.username !== "rf_app" || databaseUrl.hash) throw unavailable();
    const bucket = bindings.RF_PRIVATE_PROOFS; const assets = bindings.ASSETS; const rate = bindings.RF_WRITE_RATE_LIMIT;
    if (!bucket || typeof bucket.put !== "function" || typeof bucket.get !== "function" || typeof bucket.delete !== "function"
      || !assets || typeof assets.fetch !== "function" || !rate || typeof rate.limit !== "function") throw unavailable();
    const assetFetch = assets.fetch.bind(assets); const limit = rate.limit.bind(rate);
    const objects = createR2PrivateObjectStore({ put: bucket.put.bind(bucket), get: bucket.get.bind(bucket), delete: bucket.delete.bind(bucket) });
    const session = createHyperdrivePgRequestSession({ connectionString }, infrastructure.pgClients);
    const turnstileVerifier = createTurnstileSiteverifyAdapter(secret, infrastructure.fetch);
    const quoteTokens = new SignedP5QuoteTokens(quoteKey, p5Input);
    const capabilities = new P6ProofCapabilityService(proofKey);
    const receipts = new L4InstapayReceiptService({ mode: "manual", instructions }, capabilities);
    const admin = config.adminSecurity;
    const adminInput: AdminSecurityConfigInput = { expectedAdminHost: admin.expectedAdminHost, accessIssuer: admin.accessIssuer,
      accessAudience: admin.accessAudience, accessJwksUrl: admin.accessJwksUrl.toString(), approvedEmails: [...admin.approvedEmails], maxAccessSessionSeconds: admin.maxAccessSessionSeconds };
    const assertionVerifier = createAccessAssertionVerifier(admin, infrastructure.accessKeyResolver);
    const adminOptions: AdminShellOptions = { assertionVerifier,
      ...(infrastructure.onSafeRequestLog === undefined ? {} : { onSafeRequestLog: infrastructure.onSafeRequestLog }) };
    // Per-workflow admission keys cannot be reset by a client request ID/identity. This is approximate per-location rate limiting, not financial accounting.
    async function admitted(action: string): Promise<boolean> {
      const result = await limit({ key: `rf:public:${action}` });
      if (typeof result?.success !== "boolean") throw new Error("Admission is unavailable.");
      return result.success;
    }
    const admissionActions = new Map<string, string>([
      [P5_PUBLIC_ROUTE_MANIFEST[0].path, "quote"], [P5_PUBLIC_ROUTE_MANIFEST[1].path, config.orderTurnstileAction],
      [P4_PUBLIC_ROUTE_MANIFEST[0].path, config.consultationTurnstileAction], [P4_PUBLIC_ROUTE_MANIFEST[1].path, config.newsletterTurnstileAction],
    ]);
    const application = async (request: Request): Promise<Response> => {
      const url = new URL(request.url); const owner = applicationRouteOwnerForRequest(request.method, url.pathname);
      if (owner === "p4-public" || owner === "p5-public") {
        if (!isExactHttpsHostRequest(request, config.publicHost) || request.headers.get("Origin") !== p5.expectedPublicOrigin) return errorResponse(request, 404);
        const action = admissionActions.get(url.pathname);
        if (action !== undefined && !await admitted(action)) return errorResponse(request, 429);
      }
      return await session(async (database) => {
        const p4Repository = new P4WorkflowRepository(database, p4);
        const p5Repository = new P5OrderRepository(database, p5, { instapayReceipts: receipts });
        const workflow = new P6ProofWorkflow(new P6ProofRepository(database), capabilities, objects);
        return await createApplicationRequestHandler({ runtimeEnvironment: config.runtimeEnvironment }, {
          admin: { config: adminInput, options: adminOptions }, workspace,
          p4: { config: p4Input, publicDependencies: { repository: p4Repository, turnstileVerifier }, adminDependencies: { repository: p4Repository } },
          p5: { config: p5Input, publicDependencies: { repository: p5Repository, quoteTokens, turnstileVerifier,
            instapayProof: { mode: "manual", workflow, rateLimiter: { consume: async () => admitted(P6_PROOF_ACTION) } } }, adminDependencies: { repository: p5Repository } },
          p6: { adminDependencies: { workflow } },
        })(request);
      });
    };
    const dispatch = createWorkerStaticAssetRequestHandler(application, { fetch: assetFetch }, { expectedAdminHost: admin.expectedAdminHost });
    return Object.freeze({ publicCheckout,
      reconcileProofs: async (options: ProofReconciliationOptions): Promise<ProofReconciliationReport> => {
        if (databaseUrl.searchParams.has("options")) throw unavailable();
        return await runProofReconciliation(options, async (signal, work) => {
          const repairObjects = createR2PrivateObjectStore({ put: bucket.put.bind(bucket), get: bucket.get.bind(bucket), delete: bucket.delete.bind(bucket) }, signal);
          const repairSession = createHyperdrivePgRequestSession({ connectionString }, infrastructure.pgClients, signal);
          await repairSession(async (database) => work(new P6ProofWorkflow(new P6ProofRepository(database), capabilities, repairObjects)));
        });
      }, fetch: async (request: Request): Promise<Response> => {
      try {
        if (!isExactHttpsHostRequest(request, config.publicHost) && !isExactHttpsHostRequest(request, admin.expectedAdminHost)) return errorResponse(request, 404);
        return await dispatch(request);
      } catch { return errorResponse(request, 503); }
    } });
  } catch { throw unavailable(); }
}
