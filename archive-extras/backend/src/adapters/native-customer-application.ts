/** Hidden guest API composition over an already-installed native database. No schema application, files,
 * authentication substitute, selected ingress implementation, static fallback or active Worker import. */
import { safeErrorEnvelope } from "../errors.js";
import { isExactHttpsHostRequest } from "../http-host.js";
import { requestIdFromHeader } from "../request-id.js";
import type { D1DatabaseLike } from "../parallel/agent-a-d1/binding.js";
import { D1OrderRepository } from "../parallel/agent-a-d1/orders.js";
import { D1TelegramReceiptWorkflow } from "../parallel/agent-a-d1/telegram-receipt.js";
import { telegramOrderTarget, type TelegramOrderTarget } from "../notifications/telegram-events.js";
import type { TelegramSender } from "../notifications/telegram-transport.js";
import { L4InstapayReceiptService } from "../workflows/l4-instapay-receipt.js";
import type { P6ProofCapabilityService } from "../workflows/p6-capability.js";
import type { P5QuoteTokenService } from "../workflows/p5-quote-token.js";
import { validateP5WorkflowConfig, type P5WorkflowConfigInput } from "../workflows/p5-config.js";
import { createTelegramP5PublicRequestHandler } from "../workflows/p5-public.js";
import type { P4TurnstileVerifier } from "../workflows/p4-repository.js";
import { applyPublicResponseHeaders } from "../workflows/public-http.js";
import { createTelegramReceiptRequestHandler, TELEGRAM_RECEIPT_PATH, TELEGRAM_RECEIPT_STATUS_PATH, TELEGRAM_RECEIPT_STATUS_ACTION } from "../workflows/telegram-receipt-http.js";
import { admitted, HandoffHttpError, createTelegramHandoffPublicRequestHandler,
  TELEGRAM_HANDOFF_PATH, TELEGRAM_HANDOFF_REDEEM_PATH, TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION } from "../workflows/telegram-handoff-http.js";
import { P6_PROOF_ACTION } from "../workflows/p6-proof-contract.js";
import { withD1BusinessRequest } from "./d1-business-request.js";
import { d1P5Operation } from "./d1-p5-operation.js";
import { d1P6Operation } from "./d1-p6-review-port.js";

export interface NativeCustomerApplicationInput {
  readonly database: D1DatabaseLike;
  readonly orders: P5WorkflowConfigInput;
  readonly telegram: TelegramOrderTarget;
  readonly capabilities: P6ProofCapabilityService;
  readonly instructions: ConstructorParameters<typeof L4InstapayReceiptService>[0];
  readonly quoteTokens: P5QuoteTokenService;
  readonly turnstileVerifier: P4TurnstileVerifier;
  readonly sender: TelegramSender;
  /** Must enforce aggregate AND trusted-ingress client budgets. Original Request identity is preserved.
   * No request-ID buckets, caller-controlled headers, permissive default or capacity proof supplied here. */
  readonly admission: {
    global(input: { readonly action: string; readonly signal: AbortSignal }): Promise<boolean>;
    client(input: { readonly action: string; readonly request: Request; readonly signal: AbortSignal }): Promise<boolean>;
  };
}

export function createNativeCustomerApplication(input: NativeCustomerApplicationInput): (request: Request) => Promise<Response> {
  const ordersInput = structuredClone(input.orders), config = validateP5WorkflowConfig(ordersInput);
  const target = telegramOrderTarget(input.telegram);
  if (new URL(target.dashboardOrigin).hostname === config.expectedPublicHost
    || typeof input.database?.prepare !== "function" || typeof input.database?.batch !== "function"
    || typeof input.capabilities?.issue !== "function" || typeof input.capabilities?.verify !== "function" || typeof input.capabilities?.expiresAt !== "function"
    || typeof input.quoteTokens?.issue !== "function" || typeof input.quoteTokens?.verify !== "function"
    || typeof input.turnstileVerifier?.verify !== "function" || typeof input.admission?.global !== "function" || typeof input.admission?.client !== "function"
    || input.sender?.destination !== target.destination || typeof input.sender.sendText !== "function" || typeof input.sender.sendDocument !== "function") {
    throw new Error("The complete native customer bundle is required.");
  }
  const database: D1DatabaseLike = Object.freeze({ prepare: input.database.prepare.bind(input.database), batch: input.database.batch.bind(input.database) });
  const capabilities = input.capabilities;
  const receiptService = new L4InstapayReceiptService(structuredClone(input.instructions), capabilities);
  const tokens = Object.freeze({ issue: input.quoteTokens.issue.bind(input.quoteTokens), verify: input.quoteTokens.verify.bind(input.quoteTokens) });
  const verify = input.turnstileVerifier.verify.bind(input.turnstileVerifier);
  const sender = Object.freeze({ destination: input.sender.destination, sendText: input.sender.sendText.bind(input.sender), sendDocument: input.sender.sendDocument.bind(input.sender) });
  const admission = Object.freeze({ global: input.admission.global.bind(input.admission), client: input.admission.client.bind(input.admission) });
  const receiptPaths = [TELEGRAM_RECEIPT_PATH, TELEGRAM_RECEIPT_STATUS_PATH].map(pattern);
  const handoffPaths = [TELEGRAM_HANDOFF_PATH, TELEGRAM_HANDOFF_REDEEM_PATH].map(pattern);

  return async request => {
    const requestId = requestIdFromHeader(request.headers.get("X-Request-ID") ?? undefined);
    const failure = (status: number, code: "not_found" | "bad_request" | "too_many_requests" | "service_unavailable") => {
      const headers = new Headers({ "X-Request-ID": requestId }); applyPublicResponseHeaders(headers);
      return Response.json(safeErrorEnvelope(code, "The request could not be completed.", requestId), { status, headers });
    };
    let scopedRequest: Request | undefined;
    try {
      const url = new URL(request.url), path = url.pathname;
      const checkout = path === "/api/v1/public/checkout/quote" || path === "/api/v1/public/orders";
      const receipt = receiptPaths.some(route => route.test(path)), handoff = handoffPaths.some(route => route.test(path));
      if (request.method !== "POST" || (!checkout && !receipt && !handoff)
        || !isExactHttpsHostRequest(request, config.expectedPublicHost) || request.headers.get("Origin") !== config.expectedPublicOrigin) return failure(404, "not_found");
      if (url.search || (request.headers.has("Sec-Fetch-Site") && request.headers.get("Sec-Fetch-Site") !== "same-origin")
        || (request.headers.has("Content-Encoding") && request.headers.get("Content-Encoding") !== "identity")) return failure(400, "bad_request");
      return await withD1BusinessRequest(database, request.signal, async (db, signal) => {
        const action = checkout ? (path.endsWith("/quote") ? "checkout_quote" : config.orderTurnstileAction)
          : receipt ? (path.endsWith("/status") ? TELEGRAM_RECEIPT_STATUS_ACTION : P6_PROOF_ACTION)
          : path.endsWith("/redeem") ? TELEGRAM_HANDOFF_REDEEM_ACTION : TELEGRAM_HANDOFF_CREATE_ACTION;
        // Charge each trusted budget ONCE, BEFORE Request's stream-transfer can pull a body.
        // Inner route owners recheck the same request-local admission result, never a permissive default.
        let globalResult: Promise<boolean> | undefined, clientResult: Promise<boolean> | undefined;
        const once = async (stage: "global" | "client", requestedAction: string, localSignal: AbortSignal) => {
          if (requestedAction !== action) throw new Error("Mismatched admission scope.");
          signal.throwIfAborted(); localSignal.throwIfAborted();
          const result = await (stage === "global"
            ? globalResult ??= admission.global({ action, signal })
            : clientResult ??= admission.client({ action, request, signal }));
          signal.throwIfAborted(); localSignal.throwIfAborted(); return result;
        };
        try {
          await admitted(() => once("global", action, signal), signal);
          await admitted(() => once("client", action, signal), signal);
        } catch (error) { if (error instanceof HandoffHttpError && error.status === 429) return failure(429, "too_many_requests"); throw error; }
        // P5's verifier historically has no request signal. Bind it here to the SAME outer deadline.
        const verifier: P4TurnstileVerifier = { verify: value => verify({ ...value, signal }) };
        const orders = new D1OrderRepository(db, config, { receiptDelivery: "telegram", instapayReceipts: receiptService, telegram: target });
        const withWorkflow = async <Value>(parent: AbortSignal, work: (workflow: D1TelegramReceiptWorkflow) => Promise<Value>) =>
          // Translate outside native retirement so existing P6 HTTP errors survive unchanged.
          await d1P6Operation(() => withD1BusinessRequest(db, parent, local => work(new D1TelegramReceiptWorkflow(local, capabilities,
            new D1OrderRepository(local, config, { telegram: target }), target, sender))));
        scopedRequest = new Request(request, { signal });
        let result: Response;
        if (checkout) {
          result = await createTelegramP5PublicRequestHandler(ordersInput, { turnstileVerifier: verifier, quoteTokens: tokens, repository: {
            hasInstapayReceiptService: () => orders.hasInstapayReceiptService(),
            quote: (...args) => d1P5Operation(async () => orders.quote(...args)),
            createOrder: (...args) => d1P5Operation(() => orders.createOrder(...args)),
          } })(scopedRequest);
        } else if (receipt) {
          result = await createTelegramReceiptRequestHandler(config, { withWorkflow, turnstileVerifier: verifier,
            rateLimiter: { async consume({ action: requestedAction }) {
              return await once("global", requestedAction, signal) === true && await once("client", requestedAction, signal) === true;
            } },
          })(scopedRequest);
        } else {
          result = await createTelegramHandoffPublicRequestHandler(config, { withWorkflow, turnstileVerifier: verifier, admission: {
            global: value => once("global", value.action, value.signal),
            client: value => once("client", value.action, value.signal),
          } })(scopedRequest);
        }
        signal.throwIfAborted(); return result;
      });
    } catch (error) {
      return error instanceof HandoffHttpError && error.status === 429 ? failure(429, "too_many_requests") : failure(503, "service_unavailable");
    } finally {
      // Request construction transfers the stream. Cancel its current owner, not the locked original.
      const body = (scopedRequest ?? request).body;
      if (body && !body.locked) void body.cancel().catch(() => {});
    }
  };
}
function pattern(path: string): RegExp { return new RegExp(`^${path.replace(":publicReference", "[^/]+")}$`, "u"); }
