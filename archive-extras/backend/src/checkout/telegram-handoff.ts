/** Hidden in-memory recovery handoff client, not a receipt sender/payment decision or UI mount. No automatic retries/polls. */
import { NativeHttpTransport, HttpConnectionError, boundedJsonBody, jsonResponseValue, isHttpRecord, type HttpTransportOptions } from "../browser/http.js";
import { isP6OrderReference } from "../workflows/p6-reference.js";
import { TELEGRAM_HANDOFF_PATH, TELEGRAM_HANDOFF_TTL_MS, TELEGRAM_HANDOFF_POLL_MS, isTelegramHandoffCode,
  isTelegramHandoffToken, isTelegramHandoffSecret } from "../workflows/telegram-handoff-contract.js";
import { P6_CAPABILITY_MAX_TTL_SECONDS } from "../workflows/p6-capability-contract.js";
import { parseStrictExplicitOffsetTimestamp } from "../timestamp.js";

export const HANDOFF_RESPONSE_LIMIT = 16 * 1024;
/** Conservative browser-only ceiling; explicit checks, never a provider/global quota guarantee. */
export const HANDOFF_MAX_CHECKS = 60;
export type HandoffClientPhase = "idle" | "creating" | "waiting" | "checking" | "uncertain" | "ready" | "consumed" | "expired" | "support_required" | "closed";
export interface HandoffClientSnapshot {
  readonly phase: HandoffClientPhase;
  readonly supportCode?: string;
  readonly expiresAt?: string;
  /** Remaining local authority lifetime; no secret/capability projection. */
  readonly expiresAfterMs: number;
  readonly checkAfterMs: number;
  readonly canCheck: boolean;
}
export interface HandoffContinuation { readonly reference: string; readonly capability: string; readonly expiresAt: string }
interface Challenge { readonly secret: string; readonly code: string; readonly expiresAt: string; readonly deadline: number; next: number }
const invalid = () => new HttpConnectionError("invalid_response");
function expiry(value: unknown, now: number): number {
  if (typeof value !== "string" || value.length > 64) throw invalid();
  const parsed = parseStrictExplicitOffsetTimestamp(value)?.getTime();
  if (parsed === undefined || parsed <= now) throw invalid();
  return parsed;
}
function seconds(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > TELEGRAM_HANDOFF_TTL_MS / 1000) throw invalid();
  return Math.max(TELEGRAM_HANDOFF_POLL_MS, value * 1000);
}

export class TelegramHandoffClient {
  private readonly http: NativeHttpTransport;
  private readonly wall: () => number;
  private readonly clock: () => number;
  private phase: HandoffClientPhase = "idle";
  #challenge: Challenge | undefined;
  #continuation: (HandoffContinuation & { readonly deadline: number }) | undefined;
  private checks = 0;
  private lastClock = -Infinity;
  public constructor(private readonly reference: string, options: HttpTransportOptions & { readonly now?: () => number; readonly clock?: () => number } = {}) {
    if (!isP6OrderReference(reference)) throw new HttpConnectionError("invalid_request");
    this.http = new NativeHttpTransport(options, 1);
    this.wall = options.now ?? Date.now; this.clock = options.clock ?? (() => performance.now());
  }
  private time(): number {
    const value = this.clock();
    if (!Number.isFinite(value) || value < this.lastClock) { this.clear("expired"); throw invalid(); }
    this.lastClock = value; return value;
  }
  private now(): number {
    const value = this.wall(); if (!Number.isFinite(value)) { this.clear("expired"); throw invalid(); } return value;
  }
  private clear(phase: HandoffClientPhase): void { this.#challenge = undefined; this.#continuation = undefined; this.phase = phase; }
  private refresh(): number {
    const at = this.time(); this.now();
    if ((this.#challenge && (at >= this.#challenge.deadline || this.now() >= Date.parse(this.#challenge.expiresAt)))
      || (this.#continuation && (at >= this.#continuation.deadline || this.now() >= Date.parse(this.#continuation.expiresAt)))) this.clear("expired");
    return at;
  }
  public snapshot(): HandoffClientSnapshot {
    const at = this.refresh(); const challenge = this.#challenge;
    return Object.freeze({ phase: this.phase, ...(challenge ? { supportCode: challenge.code, expiresAt: challenge.expiresAt } : {}),
      expiresAfterMs: challenge ? Math.max(0, Math.min(challenge.deadline - at, Date.parse(challenge.expiresAt) - this.now()))
        : this.#continuation ? Math.max(0, Math.min(this.#continuation.deadline - at, Date.parse(this.#continuation.expiresAt) - this.now())) : 0,
      checkAfterMs: challenge ? Math.max(0, challenge.next - at) : 0,
      canCheck: !!challenge && (this.phase === "waiting" || this.phase === "uncertain") && at >= challenge.next && this.checks < HANDOFF_MAX_CHECKS });
  }
  private async request(token: string, secret?: string) {
    if (!isTelegramHandoffToken(token)) throw new HttpConnectionError("invalid_request");
    const path = TELEGRAM_HANDOFF_PATH.replace(":publicReference", this.reference) + (secret === undefined ? "" : "/redeem");
    return await this.http.perform(path, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json", "Cache-Control": "no-store" },
      body: boundedJsonBody({ turnstile_token: token, ...(secret === undefined ? {} : { browser_secret: secret }) }) },
    async (response, signal) => await jsonResponseValue(response, signal, HANDOFF_RESPONSE_LIMIT));
  }
  public async create(token: string): Promise<HandoffClientSnapshot> {
    if (this.phase !== "idle" || !isTelegramHandoffToken(token)) throw new HttpConnectionError("invalid_request");
    const start = this.time(); this.phase = "creating";
    try {
      const result = await this.request(token);
      if (this.phase !== "creating") return this.snapshot();
      const at = this.time(), now = this.now(), data = result.data;
      if (result.status !== 201 || !isHttpRecord(data) || !isTelegramHandoffCode(data.support_code) || !isTelegramHandoffSecret(data.browser_secret)) throw invalid();
      const until = expiry(data.expires_at, now); const delay = seconds(data.poll_after_seconds);
      const deadline = Math.min(start + TELEGRAM_HANDOFF_TTL_MS, at + Math.min(TELEGRAM_HANDOFF_TTL_MS, until - now));
      if (at >= deadline) throw invalid();
      this.#challenge = { secret: data.browser_secret, code: data.support_code, expiresAt: data.expires_at as string, deadline, next: at + delay };
      this.phase = "waiting";
    } catch { if (this.phase === "creating") this.clear("uncertain"); }
    return this.snapshot();
  }
  public async check(token: string): Promise<HandoffClientSnapshot> {
    const snapshot = this.snapshot();
    if (!snapshot.canCheck || !isTelegramHandoffToken(token)) throw new HttpConnectionError("invalid_request");
    const held = this.#challenge!; this.checks++; this.phase = "checking";
    held.next = this.time() + TELEGRAM_HANDOFF_POLL_MS;
    try {
      const result = await this.request(token, held.secret);
      this.refresh();
      if (this.phase !== "checking" || this.#challenge !== held) return this.snapshot();
      const data = result.data; const at = this.time();
      if (result.status === 422) { this.clear("support_required"); }
      else if (result.status === 202 && isHttpRecord(data) && data.state === "pending") {
        held.next = at + seconds(data.retry_after_seconds); this.phase = "waiting";
      } else if (result.status === 200 && isHttpRecord(data) && data.state === "ready" && data.reference === this.reference && isHttpRecord(data.proof_upload)) {
        const proof = data.proof_upload, now = this.now(); const until = expiry(proof.expires_at, now);
        if (until - now > P6_CAPABILITY_MAX_TTL_SECONDS * 1000 || typeof proof.capability !== "string" || !/^[!-~]{1,4096}$/u.test(proof.capability)) throw invalid();
        this.clear("ready"); this.#continuation = Object.freeze({ reference: this.reference, capability: proof.capability, expiresAt: proof.expires_at as string, deadline: at + (until - now) });
      } else throw invalid();
    } catch { if (this.phase === "checking") this.phase = "uncertain"; }
    if (this.checks >= HANDOFF_MAX_CHECKS && (this.phase === "waiting" || this.phase === "uncertain")) this.clear("support_required");
    return this.snapshot();
  }
  /** Transfer once to an in-memory receipt-flow owner. Ready means handoff only, NEVER receipt sent or payment received. */
  public takeContinuation(): HandoffContinuation | undefined {
    this.refresh(); if (this.phase !== "ready" || !this.#continuation) return undefined;
    const { reference, capability, expiresAt } = this.#continuation; this.clear("consumed"); return Object.freeze({ reference, capability, expiresAt });
  }
  /** Route/pagehide owner must call this; reload cannot recover a lost memory-only challenge. */
  public close(): void { this.clear("closed"); this.http.close(); }
}
