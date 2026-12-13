/** One transient checkout intention. Server owns all business state; unknown mutations never unlock a new order. */
import { CheckoutTransport } from "./transport.js";
import { checkoutOrderBusiness, checkoutQuote, checkoutQuoteBody, type CheckoutBusiness, type CheckoutQuote, type CheckoutQuoteDisplay } from "./model.js";
import { parseP5OrderSubmission, parseP5QuoteRequest, type P5QuoteRequest, type P5CartLineInput } from "../workflows/p5-validation.js";
import { requireIdempotencyKey } from "../workflows/p4-validation.js";
import { isP6OrderReference } from "../workflows/p6-reference.js";
import { parseStrictExplicitOffsetTimestamp } from "../timestamp.js";
import { p8PublicReceipt, p8PublicRequest, type P8PublicReceipt } from "../workspace/p8-public-flow.js";
import { p8ProofUploadRequest, type P8AwaitingProofReceipt } from "../workspace/p8-instapay.js";
import type { P8HttpRequest, P8HttpResponse } from "../workspace/p8-contract.js";
import { boundedJsonBody, type HttpTransportOptions } from "../browser/http.js";

type CodReceipt = Extract<P8PublicReceipt, { kind: "order_submitted" }>;
type PendingReceipt = Extract<P8PublicReceipt, { kind: "manual_transfer_pending_review" }>;
export type CheckoutReceipt = CodReceipt | PendingReceipt | Omit<P8AwaitingProofReceipt, "proofUpload">;
export type CheckoutState =
  | { readonly kind: "idle" | "quoting" | "submitting" | "uploading" | "paused" }
  | { readonly kind: "error"; readonly reason: "invalid_input" | "quote_failed" | "quote_expired" | "denied" }
  | { readonly kind: "ready"; readonly quote: CheckoutQuoteDisplay; readonly issue?: "invalid_input" | "rejected" | "method_unavailable" }
  | { readonly kind: "receipt"; readonly receipt: CheckoutReceipt; readonly issue?: "invalid_file_or_verification" }
  | { readonly kind: "uncertain"; readonly operation: "order" | "proof"; readonly canRetry: true; readonly issue?: "verification_required" }
  | { readonly kind: "support"; readonly reference?: string }
  | { readonly kind: "closed"; readonly needsSupport: boolean };
interface OrderIntent { readonly kind: "order"; readonly key: string; readonly business: CheckoutBusiness }
interface ProofIntent { readonly kind: "proof"; readonly key: string; readonly proof: Blob; readonly receipt: P8AwaitingProofReceipt }
export interface CheckoutControllerOptions extends HttpTransportOptions {
  readonly now?: () => number;
  readonly keyFactory?: () => string;
  readonly document?: Document;
  /** Synchronous bookkeeping only; failure cannot negate a server-accepted order. No PII/capability. */
  readonly onOrderAccepted?: (items: readonly P5CartLineInput[]) => void;
}

export class CheckoutController extends EventTarget {
  private transport: CheckoutTransport;
  private readonly transportOptions: HttpTransportOptions;
  private readonly now: () => number;
  private readonly keyFactory: () => string;
  private readonly document: Document | undefined;
  private readonly onOrderAccepted: CheckoutControllerOptions["onOrderAccepted"];
  private state: CheckoutState = { kind: "idle" };
  private cart: P5QuoteRequest | undefined;
  private quoteValue: CheckoutQuote | undefined;
  private intent: OrderIntent | ProofIntent | undefined;
  private transfer: P8AwaitingProofReceipt | undefined;
  private generation = 0;
  private retired = false;
  private unresolved = false;
  private expiryTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly onPageHide = () => this.close();
  private readonly onVisibility = () => { if (this.document?.hidden) this.hide(); };

  public constructor(options: CheckoutControllerOptions = {}) {
    super(); this.transportOptions = { ...(options.fetcher === undefined ? {} : { fetcher: options.fetcher }), ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }) };
    this.transport = new CheckoutTransport(this.transportOptions); this.now = options.now ?? Date.now;
    this.keyFactory = options.keyFactory ?? (() => crypto.randomUUID());
    this.onOrderAccepted = options.onOrderAccepted;
    this.document = options.document ?? (typeof document === "undefined" ? undefined : document);
    this.document?.defaultView?.addEventListener("pagehide", this.onPageHide);
    this.document?.addEventListener("visibilitychange", this.onVisibility);
  }
  private time(): number { const value = this.now(); return Number.isFinite(value) ? value : Infinity; }
  private setState(state: CheckoutState): void { this.state = state; this.armExpiry(); this.dispatchEvent(new Event("change")); }
  /** One deadline timer, not polling. Long dates are clamped to the native timer range, never a new quote TTL. */
  private armExpiry(): void {
    clearTimeout(this.expiryTimer); this.expiryTimer = undefined;
    if (this.retired) return;
    const at = this.state.kind === "ready" || this.state.kind === "uncertain" && this.intent?.kind === "order"
      ? this.quoteValue?.expiresAt
      : (this.state.kind === "receipt" || this.state.kind === "uncertain" || this.state.kind === "paused") && this.transfer !== undefined
      ? parseStrictExplicitOffsetTimestamp(this.transfer.proofUpload.expiresAt)?.getTime() : undefined;
    if (at !== undefined) this.expiryTimer = setTimeout(() => { this.expiryTimer = undefined; this.expire(); this.armExpiry(); }, Math.max(1, Math.min(at - this.time(), 2_147_483_647)));
  }
  public snapshot(): CheckoutState { this.expire(); return structuredClone(this.state); }
  private available(): boolean {
    if (this.retired) return false;
    if (this.document?.hidden) { this.hide(); return false; }
    this.expire(); return !this.retired;
  }
  private erase(): void { this.cart = undefined; this.quoteValue = undefined; this.intent = undefined; this.transfer = undefined; }
  private support(reference = this.transfer?.reference): void {
    this.unresolved = true; this.erase();
    this.setState({ kind: "support", ...(reference === undefined ? {} : { reference }) });
  }
  private expire(): void {
    if (this.retired) return;
    const now = this.time();
    if (this.state.kind === "ready" && (this.quoteValue?.expiresAt ?? -Infinity) <= now) {
      this.erase(); this.setState({ kind: "error", reason: "quote_expired" });
    } else if (this.state.kind === "uncertain" && this.intent?.kind === "order" && (this.quoteValue?.expiresAt ?? -Infinity) <= now) {
      this.support();
    } else if ((this.state.kind === "receipt" || this.state.kind === "uncertain" || this.state.kind === "paused") && this.transfer !== undefined
      && (parseStrictExplicitOffsetTimestamp(this.transfer.proofUpload.expiresAt)?.getTime() ?? -Infinity) <= now) {
      this.support();
    }
  }

  /** Quote refresh is allowed only before a potentially committed order; no hidden re-quote during recovery. */
  public async quote(input: unknown): Promise<void> {
    if (!this.available() || !["idle", "ready", "error"].includes(this.state.kind) || this.unresolved || this.intent !== undefined) return;
    this.erase();
    let cart: P5QuoteRequest;
    try { cart = parseP5QuoteRequest(input); } catch { this.setState({ kind: "error", reason: "invalid_input" }); return; }
    const generation = ++this.generation; this.setState({ kind: "quoting" });
    if (generation !== this.generation || this.retired) return;
    let response: P8HttpResponse;
    try { response = await this.transport.send(p8PublicRequest({ kind: "quote", body: checkoutQuoteBody(cart) })); }
    catch { if (generation === this.generation) this.setState({ kind: "error", reason: "quote_failed" }); return; }
    if (generation !== this.generation || this.retired) return;
    let value: CheckoutQuote;
    try { value = checkoutQuote(response, cart, this.time()); }
    catch { this.setState({ kind: "error", reason: response.status === 401 || response.status === 403 ? "denied" : "quote_failed" }); return; }
    this.cart = cart; this.quoteValue = value; this.setState({ kind: "ready", quote: value.display });
  }

  /** Only an unsubmitted quote may be invalidated by an external cart edit. Never resets an unknown intention. */
  public invalidateQuote(): void {
    if (!this.available() || this.state.kind !== "ready" || this.intent !== undefined || this.unresolved) return;
    this.erase(); this.setState({ kind: "idle" });
  }

  public async submit(details: unknown, verification: string): Promise<void> {
    if (!this.available() || this.state.kind !== "ready" || this.quoteValue === undefined || this.cart === undefined) return;
    let intent: OrderIntent;
    try {
      const business = checkoutOrderBusiness(details, this.quoteValue, this.cart, verification);
      intent = { kind: "order", business, key: requireIdempotencyKey(this.keyFactory()) };
    } catch { this.setState({ kind: "ready", quote: this.quoteValue.display, issue: "invalid_input" }); return; }
    this.intent = intent; await this.sendOrder(intent, verification, false);
  }
  public async retryOrder(verification: string): Promise<void> {
    if (!this.available() || this.state.kind !== "uncertain" || this.intent?.kind !== "order") return;
    try { const body = { ...this.intent.business, turnstile_token: verification }; parseP5OrderSubmission(body); boundedJsonBody(body); }
    catch { this.setState({ kind: "uncertain", operation: "order", canRetry: true, issue: "verification_required" }); return; }
    await this.sendOrder(this.intent, verification, true);
  }
  private async sendOrder(intent: OrderIntent, verification: string, recovery: boolean): Promise<void> {
    const request = p8PublicRequest({ kind: "order", body: { ...intent.business, turnstile_token: verification }, idempotencyKey: intent.key });
    const generation = ++this.generation; this.setState({ kind: "submitting" });
    if (generation !== this.generation || this.retired) return;
    this.unresolved = true;
    let response: P8HttpResponse;
    try { response = await this.transport.send(request); }
    catch { if (generation === this.generation) this.unknown("order"); return; }
    if (generation !== this.generation || this.retired) return;
    const receipt = p8PublicReceipt(response, this.time());
    const allowed = intent.business.payment_method === "cod" ? receipt.kind === "order_submitted"
      : ["manual_transfer_awaiting_proof", "manual_transfer_pending_review", "manual_transfer_support_required"].includes(receipt.kind);
    if (allowed && "reference" in receipt && isP6OrderReference(receipt.reference)) {
      if (receipt.kind === "manual_transfer_awaiting_proof" && receipt.expectedTotalPiastres !== this.quoteValue?.display.total_piastres) { this.unknown("order"); return; }
      const purchased = Object.freeze(this.cart!.items.map((line) => Object.freeze({ ...line })));
      this.erase();
      this.unresolved = receipt.kind === "manual_transfer_awaiting_proof" || receipt.kind === "manual_transfer_support_required";
      try { this.onOrderAccepted?.(purchased); } catch { /* Cart bookkeeping is not server/order authority. */ }
      if (generation !== this.generation || this.retired) return;
      if (receipt.kind === "manual_transfer_support_required") { this.support(receipt.reference); return; }
      if (receipt.kind === "manual_transfer_awaiting_proof") {
        this.transfer = receipt; const { proofUpload: _private, ...display } = receipt;
        this.setState({ kind: "receipt", receipt: display }); return;
      }
      if (receipt.kind === "order_submitted" || receipt.kind === "manual_transfer_pending_review") {
        this.unresolved = false; this.setState({ kind: "receipt", receipt }); return;
      }
    }
    const code = response.problem?.code;
    const stale = response.status === 409 && code === "quote_stale";
    const definite = response.status === 400 && code === "bad_request" || response.status === 413 && code === "payload_too_large"
      || response.status === 422 && (code === "unprocessable_entity" || code === "payment_method_unavailable")
      || response.status === 429 && code === "too_many_requests" || (response.status === 401 || response.status === 403) && code === "unauthorized"
      || response.status === 404 && code === "not_found";
    if (!recovery && (stale || definite)) {
      this.intent = undefined; this.unresolved = false;
      if (stale || response.status === 401 || response.status === 403 || response.status === 404) {
        this.erase(); this.setState({ kind: "error", reason: stale ? "quote_expired" : response.status === 404 ? "quote_failed" : "denied" });
      } else {
        this.setState({ kind: "ready", quote: this.quoteValue!.display, issue: code === "payment_method_unavailable" ? "method_unavailable" : "rejected" }); this.expire();
      }
    } else if (recovery && [401, 403, 409].includes(response.status)) { this.support(); }
    else this.unknown("order");
  }
  private unknown(operation: "order" | "proof"): void {
    this.setState({ kind: "uncertain", operation, canRetry: true }); this.expire();
  }

  public async upload(proof: Blob, verification: string): Promise<void> {
    if (!this.available() || this.state.kind !== "receipt" || this.transfer === undefined || this.intent !== undefined) return;
    let intent: ProofIntent; let request: P8HttpRequest;
    try {
      const key = requireIdempotencyKey(this.keyFactory());
      request = p8ProofUploadRequest(this.transfer, proof, verification, key, this.time());
      intent = { kind: "proof", key, receipt: this.transfer, proof: (request.body as FormData).get("proof") as Blob };
    } catch { this.setState({ ...this.state, issue: "invalid_file_or_verification" }); return; }
    this.intent = intent; await this.sendProof(intent, request);
  }
  public async retryProof(verification: string): Promise<void> {
    if (!this.available() || this.state.kind !== "uncertain" || this.intent?.kind !== "proof") return;
    let request: P8HttpRequest;
    try { request = p8ProofUploadRequest(this.intent.receipt, this.intent.proof, verification, this.intent.key, this.time()); }
    catch { this.setState({ kind: "uncertain", operation: "proof", canRetry: true, issue: "verification_required" }); return; }
    await this.sendProof(this.intent, request);
  }
  private async sendProof(intent: ProofIntent, request: P8HttpRequest): Promise<void> {
    const generation = ++this.generation; this.setState({ kind: "uploading" });
    if (generation !== this.generation || this.retired) return;
    let response: P8HttpResponse;
    try { response = await this.transport.send(request); }
    catch { if (generation === this.generation) this.unknown("proof"); return; }
    if (generation !== this.generation || this.retired) return;
    const receipt = p8PublicReceipt(response, this.time(), intent.receipt.reference);
    if (receipt.kind === "manual_transfer_pending_review") {
      this.erase(); this.unresolved = false; this.setState({ kind: "receipt", receipt });
    } else if (response.status >= 400 && response.status < 500) { this.support(intent.receipt.reference); }
    else this.unknown("proof");
  }
  /** App-switch continuity only before proof: keep the original unexpired receipt privately, never a selected file. */
  private hide(): void {
    if (this.retired || this.state.kind === "paused") return;
    if (this.state.kind === "receipt" && this.transfer !== undefined && this.intent === undefined) {
      this.generation++; this.transport.close(); this.setState({ kind: "paused" }); this.expire();
    } else this.close();
  }
  public resumeTransfer(): void {
    if (this.retired || this.document?.hidden || this.state.kind !== "paused") return;
    this.expire();
    if (this.state.kind !== "paused" || this.transfer === undefined) return;
    this.transport = new CheckoutTransport(this.transportOptions);
    const { proofUpload: _private, ...receipt } = this.transfer;
    this.setState({ kind: "receipt", receipt });
  }
  /** Synchronous terminal privacy retirement. Does not cancel a server commit or offer a fresh order after uncertainty. */
  public close(): void {
    if (this.retired) return;
    this.retired = true; this.generation++; this.transport.close(); this.erase();
    this.document?.defaultView?.removeEventListener("pagehide", this.onPageHide);
    this.document?.removeEventListener("visibilitychange", this.onVisibility);
    this.setState({ kind: "closed", needsSupport: this.unresolved });
  }
  public destroy(): void { this.close(); }
}
