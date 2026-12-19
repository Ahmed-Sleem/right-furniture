/** Hidden selected native A+B STAFF composition. No public checkout, schema application, active Worker import or fallback.
 * The caller supplies one already-installed primary D1 binding and approved infrastructure. Not a launch-ready profile. */
import { createRequestAuthenticatedAdminSiteRequestHandler } from "../admin-site/handler.js";
import { isAdminSitePath, validatedAdminSiteBundle, type AdminSiteBundle } from "../admin-site/contract.js";
import { safeErrorEnvelope } from "../errors.js";
import { requestIdFromHeader } from "../request-id.js";
import { applyAdminResponseHeaders } from "../security/admin-headers.js";
import { staffD1Binding } from "./d1-staff-binding.js";
import { createD1StaffAuthStore } from "../parallel/agent-b-auth/d1-staff-auth-store.js";
import { validateStaffAuthConfig, type StaffAuthConfigInput } from "../parallel/agent-b-auth/config.js";
import { createStaffSessionIdentityPort } from "../parallel/agent-b-auth/identity-port.js";
import type { D1DatabaseLike } from "../parallel/agent-a-d1/binding.js";
import { D1OrderRepository } from "../parallel/agent-a-d1/orders.js";
import { D1InstaPayRepository } from "../parallel/agent-a-d1/instapay.js";
import { D1TelegramReceiptWorkflow } from "../parallel/agent-a-d1/telegram-receipt.js";
import { telegramOrderTarget, type TelegramOrderTarget } from "../notifications/telegram-events.js";
import type { TelegramSender } from "../notifications/telegram-transport.js";
import type { P6ProofCapabilityService } from "../workflows/p6-capability.js";
import { validateP5WorkflowConfig, type P5WorkflowConfigInput } from "../workflows/p5-config.js";
import { createRequestAuthenticatedP5AdminRequestHandler } from "../workflows/p5-admin.js";
import { createRequestAuthenticatedP6AdminRequestHandler } from "../workflows/p6-admin.js";
import { TELEGRAM_STAFF_RECEIPT_PATH, TELEGRAM_STAFF_RECONCILE_PATH } from "../workflows/telegram-receipt-staff-contract.js";
import { TELEGRAM_HANDOFF_APPROVAL_PATH } from "../workflows/telegram-handoff-contract.js";
import { createRequestAuthenticatedTelegramReceiptStaffRequestHandler, type TelegramStaffReceiptDependencies } from "../workflows/telegram-receipt-staff-http.js";
import { createGithubStaffAdminBoundary, type GithubStaffAdminBoundaryOptions } from "./github-staff-admin.js";
import { withD1BusinessRequest } from "./d1-business-request.js";
import { createD1P5AdminPort } from "./d1-p5-admin-port.js";
import { createD1P6ReviewPort } from "./d1-p6-review-port.js";
import { createD1TelegramStaffSession } from "./d1-telegram-staff-port.js";

export interface NativeStaffApplicationInput {
  readonly database: D1DatabaseLike;
  readonly auth: StaffAuthConfigInput;
  readonly orders: P5WorkflowConfigInput;
  /** Build from the explicit no-file staff entry; never serve these code assets from a public fallback. */
  readonly workspace: AdminSiteBundle;
  readonly telegram: TelegramOrderTarget;
  readonly capabilities: P6ProofCapabilityService;
  readonly sender: TelegramSender;
  /** Trusted ingress aggregate+actor limits; no request-ID buckets or permissive production default. */
  readonly admission: TelegramStaffReceiptDependencies["admission"];
}
export type NativeStaffApplicationOptions = Omit<GithubStaffAdminBoundaryOptions, "registerRoutes">;

export function createNativeStaffApplication(input: NativeStaffApplicationInput,
  options: NativeStaffApplicationOptions = {}): (request: Request) => Promise<Response> {
  const authInput = structuredClone(input.auth), ordersInput = structuredClone(input.orders);
  const auth = validateStaffAuthConfig(authInput), config = validateP5WorkflowConfig(ordersInput);
  const workspace = validatedAdminSiteBundle(input.workspace), target = telegramOrderTarget(input.telegram);
  if (auth.expectedAdminHost === config.expectedPublicHost || target.dashboardOrigin !== auth.expectedAdminOrigin
    || typeof input.database?.prepare !== "function" || typeof input.database?.batch !== "function"
    || typeof input.admission?.consume !== "function" || typeof input.capabilities?.verify !== "function"
    || typeof input.capabilities?.issue !== "function" || input.sender?.destination !== target.destination
    || typeof input.sender.sendText !== "function" || typeof input.sender.sendDocument !== "function"
    || "assertionVerifier" in options || "identityPort" in options || "registerRoutes" in options) {
    throw new Error("The complete native staff bundle is required.");
  }
  const database: D1DatabaseLike = Object.freeze({ prepare: input.database.prepare.bind(input.database), batch: input.database.batch.bind(input.database) });
  const capabilities = input.capabilities;
  const sender = Object.freeze({ destination: input.sender.destination,
    sendText: input.sender.sendText.bind(input.sender), sendDocument: input.sender.sendDocument.bind(input.sender) });
  const admission = Object.freeze({ consume: input.admission.consume.bind(input.admission) });
  const capturedOptions = { ...options, ...(options.githubClient === undefined ? {} : { githubClient: Object.freeze({
    exchangeCode: options.githubClient.exchangeCode.bind(options.githubClient),
    fetchGithubAccountId: options.githubClient.fetchGithubAccountId.bind(options.githubClient),
  }) }) };
  const receiptRoutes = [TELEGRAM_STAFF_RECEIPT_PATH, TELEGRAM_STAFF_RECONCILE_PATH, TELEGRAM_HANDOFF_APPROVAL_PATH]
    .map(path => new RegExp(`^${path.replace(":attemptId", "[^/]+")}$`, "u"));
  const host = { expectedAdminHost: auth.expectedAdminHost };
  // Exercise all startup validation without SQL. Never migrate, probe a customer table, or start a provider request here.
  createGithubStaffAdminBoundary(authInput, createD1StaffAuthStore(staffD1Binding(database)), capturedOptions);
  return async request => {
    const requestId = requestIdFromHeader(request.headers.get("X-Request-ID") ?? undefined);
    let scopedRequest: Request | undefined;
    try {
      return await withD1BusinessRequest(database, request.signal, async (db, signal) => {
        const store = createD1StaffAuthStore(staffD1Binding(db));
        const admin = { ...capturedOptions, identityPort: createStaffSessionIdentityPort(store, auth) };
        const orders = new D1OrderRepository(db, config, { telegram: target });
        const p5 = createRequestAuthenticatedP5AdminRequestHandler(host, ordersInput, { repository: createD1P5AdminPort(orders) }, { admin });
        const review = new D1InstaPayRepository(db, { telegramReceipts: true, telegram: { target, orders } });
        const p6 = createRequestAuthenticatedP6AdminRequestHandler(host, { workflow: createD1P6ReviewPort(review) }, { admin, receiptProfile: "telegram" });
        const receipts = createRequestAuthenticatedTelegramReceiptStaffRequestHandler(host, { admission,
          withWorkflow: createD1TelegramStaffSession(async (parent, work) => {
            parent.throwIfAborted(); signal.throwIfAborted();
            return await withD1BusinessRequest(db, parent, async local => work(new D1TelegramReceiptWorkflow(local, capabilities,
              new D1OrderRepository(local, config, { telegram: target }), target, sender)));
          }),
        }, admin);
        const site = createRequestAuthenticatedAdminSiteRequestHandler(host, admin, workspace);
        const boundary = createGithubStaffAdminBoundary(authInput, store, capturedOptions);
        const path = new URL(request.url).pathname;
        const selected = isAdminSitePath(path) && !path.startsWith("/staff/auth/") ? site
          : receiptRoutes.some(route => route.test(path)) ? receipts
          : path === "/api/v1/admin/instapay/attempts" || path.startsWith("/api/v1/admin/instapay/attempts/") ? p6
          : /^\/api\/v1\/admin\/(?:orders|customers)(?:\/|$)/u.test(path) || path === "/api/v1/admin/analytics/orders" ? p5 : boundary;
        // Body readers, identity and SQL share the outer request deadline, not fresh independent 30s windows.
        scopedRequest = new Request(request, { signal });
        const result = await selected(scopedRequest); signal.throwIfAborted(); return result;
      });
    } catch {
      const headers = new Headers({ "X-Request-ID": requestId }); applyAdminResponseHeaders(headers, "api");
      return Response.json(safeErrorEnvelope("service_unavailable", "The request could not be completed.", requestId), { status: 503, headers });
    } finally {
      // Request construction transfers the stream; cancel its current owner even on pre-body identity/admission failure.
      const body = (scopedRequest ?? request).body;
      if (body && !body.locked) void body.cancel().catch(() => {});
    }
  };
}
