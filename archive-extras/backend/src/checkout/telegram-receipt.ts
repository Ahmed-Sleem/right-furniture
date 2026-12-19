/** Hidden memory-only customer receipt flow. Not mounted; delivery is never a payment decision. */
import { NativeHttpTransport, HttpConnectionError, jsonResponseValue, isHttpRecord, type HttpTransportOptions } from "../browser/http.js";
import { createP8ProofUploadBody } from "../workspace/p8-instapay.js";
import { isP6OrderReference } from "../workflows/p6-reference.js";
import { requireIdempotencyKey } from "../workflows/p4-validation.js";
import { P6_MAX_PROOF_BYTES } from "../workflows/p6-image.js";
import { P6_CAPABILITY_MAX_TTL_SECONDS } from "../workflows/p6-capability-contract.js";
import { TELEGRAM_RECEIPT_PATH, TELEGRAM_RECEIPT_STATUS_PATH, isTelegramReceiptVerificationToken } from "../workflows/telegram-receipt-contract.js";
import { TELEGRAM_DELIVERY_POLICY } from "../notifications/telegram-delivery-policy.js";
import { parseStrictExplicitOffsetTimestamp } from "../timestamp.js";
import type { HandoffContinuation } from "./telegram-handoff.js";

export const RECEIPT_CLIENT_LIMITS = Object.freeze({ sends: 5, checks: 60, spacingMs: 5000, responseBytes: 16 * 1024 });
export type ReceiptClientPhase = "ready" | "sending" | "checking" | "pending" | "retry" | "uncertain" | "sent" | "failed" | "support_required" | "expired" | "closed";
export interface ReceiptClientSnapshot {
  readonly phase: ReceiptClientPhase;
  readonly hasFile: boolean;
  readonly sendLimitReached: boolean;
  readonly canSend: boolean;
  readonly canCheck: boolean;
  readonly retryRequiresAcknowledgment: boolean;
  readonly actionAfterMs: number;
  /** Local repaint deadline only; never authority or permission to renew. */
  readonly expiresAfterMs: number;
  readonly acceptedParts?: number;
  readonly totalParts?: number;
}
interface Authority { readonly capability: string; readonly expiresAt: string; readonly deadline: number }
interface Progress { readonly state: "pending" | "sending" | "retry" | "uncertain" | "sent" | "failed"; readonly accepted: number; readonly total: number; readonly delay: number }
const invalid = () => new HttpConnectionError("invalid_request");
function exact(value: Record<string, unknown>, keys: readonly string[]): boolean { return Object.keys(value).every((key) => keys.includes(key)); }
function parseProgress(raw: unknown, status: number, reference: string): Progress | undefined {
  if (!isHttpRecord(raw) || !exact(raw, ["reference", "delivery"]) || !isHttpRecord(raw.delivery)) throw invalid();
  const delivery = raw.delivery;
  // Interrupted HTTP work has no counters/reference. It is deliberately not a success acknowledgment.
  if (status === 202 && !("reference" in raw) && exact(delivery, ["state"]) && delivery.state === "uncertain") return undefined;
  if (raw.reference !== reference || !exact(delivery, ["state", "accepted_parts", "total_parts", "retry_after_seconds"])) throw invalid();
  const { state, accepted_parts: accepted, total_parts: total, retry_after_seconds: retry } = delivery;
  if (typeof state !== "string" || !["pending", "sending", "retry", "uncertain", "sent", "failed"].includes(state)
    || typeof accepted !== "number" || !Number.isSafeInteger(accepted) || accepted < 0
    || typeof total !== "number" || !Number.isSafeInteger(total) || total < 0 || total > TELEGRAM_DELIVERY_POLICY.maxParts || accepted > total
    || (state === "sent" ? status !== 200 || total < 2 || accepted !== total : status !== 202)
    || (total === 0 && (state !== "pending" || accepted !== 0))
    || (total > 0 && (total < 2 || (state !== "sent" && accepted === total)))
    || ((state === "retry") !== (retry !== undefined))
    || (retry !== undefined && (state !== "retry" || typeof retry !== "number" || !Number.isSafeInteger(retry) || retry < 1 || retry > 86400))) throw invalid();
  return { state: state as Progress["state"], accepted, total, delay: Math.max(RECEIPT_CLIENT_LIMITS.spacingMs, typeof retry === "number" ? retry * 1000 : 0) };
}

/** Accepts the original continuation or the handoff owner's one-time transfer; never recovers secrets from storage/URL. */
export class TelegramReceiptClient {
  private readonly http: NativeHttpTransport;
  private readonly reference: string;
  private readonly wall: () => number;
  private readonly clock: () => number;
  private readonly keyFactory: () => string;
  #authority: Authority | undefined;
  #file: Blob | undefined;
  #key: string | undefined;
  private phase: ReceiptClientPhase = "ready";
  private lastClock = -Infinity;
  private next = 0;
  private sends = 0;
  private checks = 0;
  private checked = true;
  private progress: Progress | undefined;
  public constructor(continuation: HandoffContinuation, options: HttpTransportOptions & { readonly now?: () => number; readonly clock?: () => number; readonly idempotencyKey?: () => string } = {}) {
    this.wall = options.now ?? Date.now; this.clock = options.clock ?? (() => performance.now());
    this.keyFactory = options.idempotencyKey ?? (() => crypto.randomUUID());
    const now = this.wall(), at = this.clock();
    const until = typeof continuation?.expiresAt === "string" && continuation.expiresAt.length <= 64 ? parseStrictExplicitOffsetTimestamp(continuation.expiresAt)?.getTime() : undefined;
    if (!isP6OrderReference(continuation?.reference) || typeof continuation.capability !== "string" || !/^[a-z0-9_.-]{1,4096}$/iu.test(continuation.capability)
      || !Number.isFinite(now) || !Number.isFinite(at) || until === undefined || until <= now || until - now > P6_CAPABILITY_MAX_TTL_SECONDS * 1000) throw invalid();
    this.reference = continuation.reference; this.lastClock = at;
    this.#authority = Object.freeze({ capability: continuation.capability, expiresAt: continuation.expiresAt, deadline: at + (until - now) });
    this.http = new NativeHttpTransport({ ...options, timeoutMs: options.timeoutMs ?? 35000 }, 1);
  }
  private retire(phase: ReceiptClientPhase): void { this.#authority = undefined; this.#file = undefined; this.#key = undefined; this.phase = phase; }
  private refresh(): number {
    const at = this.clock(), now = this.wall();
    if (!Number.isFinite(at) || at < this.lastClock || !Number.isFinite(now)) { if (this.#authority) this.retire("expired"); return 0; }
    this.lastClock = at;
    if (this.#authority && (at >= this.#authority.deadline || now >= Date.parse(this.#authority.expiresAt))) this.retire("expired");
    return at;
  }
  private busy(): boolean { return this.phase === "sending" || this.phase === "checking"; }
  public snapshot(): ReceiptClientSnapshot {
    const at = this.refresh(), usable = !!this.#authority && !this.busy() && at >= this.next;
    return Object.freeze({ phase: this.phase, sendLimitReached: this.sends >= RECEIPT_CLIENT_LIMITS.sends, hasFile: !!this.#file,
      canSend: usable && !!this.#file && this.checked && this.sends < RECEIPT_CLIENT_LIMITS.sends,
      canCheck: usable && this.checks < RECEIPT_CLIENT_LIMITS.checks,
      expiresAfterMs: this.#authority ? Math.max(0, this.#authority.deadline - at) : 0,
      retryRequiresAcknowledgment: this.sends > 0, actionAfterMs: this.#authority ? Math.max(0, this.next - at) : 0,
      ...(this.progress ? { acceptedParts: this.progress.accepted, totalParts: this.progress.total } : {}) });
  }
  /** Keep only opaque bounded bytes, never an original filename/type, data URL or decoded image. */
  public selectFile(file: Blob): ReceiptClientSnapshot {
    this.refresh();
    if (!this.#authority || this.busy() || !(file instanceof Blob) || file.size < 1 || file.size > P6_MAX_PROOF_BYTES) throw invalid();
    this.#file = file.slice(0, file.size, "application/octet-stream");
    return this.snapshot();
  }
  public clearFile(): ReceiptClientSnapshot {
    this.refresh(); if (this.busy()) throw invalid(); this.#file = undefined; return this.snapshot();
  }
  public async send(token: string, acknowledgePossibleDuplicate = false): Promise<ReceiptClientSnapshot> {
    if (!this.snapshot().canSend || !isTelegramReceiptVerificationToken(token) || (this.sends > 0 && acknowledgePossibleDuplicate !== true)) throw invalid();
    // One stable key for this generation, including reselection; backend digest matching remains authoritative.
    const key = this.#key ?? this.keyFactory(); requireIdempotencyKey(key);
    const body = createP8ProofUploadBody(this.#authority!.capability, this.#file!, token);
    this.#key = key; this.sends++; this.checked = false;
    return await this.perform(false, body, key);
  }
  public async check(token: string): Promise<ReceiptClientSnapshot> {
    if (!this.snapshot().canCheck || !isTelegramReceiptVerificationToken(token)) throw invalid();
    const body = new FormData(); body.append("capability", this.#authority!.capability); body.append("turnstile_token", token);
    this.checks++; this.checked = true;
    return await this.perform(true, body);
  }
  private async perform(statusOnly: boolean, body: FormData, key?: string): Promise<ReceiptClientSnapshot> {
    const held = this.#authority!;
    this.phase = statusOnly ? "checking" : "sending"; this.next = this.refresh() + RECEIPT_CLIENT_LIMITS.spacingMs;
    if (this.#authority !== held) return this.snapshot();
    try {
      const path = (statusOnly ? TELEGRAM_RECEIPT_STATUS_PATH : TELEGRAM_RECEIPT_PATH).replace(":publicReference", this.reference);
      const result = await this.http.perform(path, { method: "POST", headers: { Accept: "application/json", "Cache-Control": "no-store", ...(key ? { "Idempotency-Key": key } : {}) }, body },
        async (response, signal) => await jsonResponseValue(response, signal, RECEIPT_CLIENT_LIMITS.responseBytes));
      const at = this.refresh();
      if (this.#authority !== held || !this.busy()) return this.snapshot();
      if (result.status === 401 || result.status === 403 || result.status === 409) this.retire("support_required");
      else {
        if (result.status !== 200 && result.status !== 202) throw invalid();
        const progress = parseProgress(result.data, result.status, this.reference);
        if (!progress) { this.progress = undefined; this.phase = "uncertain"; }
        else {
          this.progress = Object.freeze(progress); this.next = Math.max(this.next, at + progress.delay);
          if (progress.state === "sent" || progress.state === "failed") this.retire(progress.state);
          else this.phase = progress.state === "sending" ? "pending" : progress.state;
        }
      }
    } catch {
      this.refresh(); if (this.#authority === held && this.busy()) { this.progress = undefined; this.phase = "uncertain"; }
    }
    if (this.#authority && this.checks >= RECEIPT_CLIENT_LIMITS.checks) this.retire("support_required");
    return this.snapshot();
  }
  /** Called by route/pagehide owner. Abort is NOT evidence that a server/provider mutation failed. */
  public close(): void { this.retire("closed"); this.http.close(); }
}
