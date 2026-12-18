/** Browser-secret/phone-code handoff library. No HTTP mount, identity verification, logging or automatic recovery. */
import { withinTransaction, type SqlExecutor } from "../database-boundary.js";
import { P6ProofCapabilityService } from "../workflows/p6-capability.js";
import { isP6OrderReference } from "../workflows/p6-reference.js";
import { P6DomainError } from "../workflows/p6-repository.js";

import { TELEGRAM_HANDOFF_TTL_MS, TELEGRAM_HANDOFF_POLL_MS, isTelegramHandoffCode, isTelegramHandoffSecret } from "../workflows/telegram-handoff-contract.js";
export { TELEGRAM_HANDOFF_TTL_MS, TELEGRAM_HANDOFF_POLL_MS } from "../workflows/telegram-handoff-contract.js";
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const invalid = () => new P6DomainError("capability_invalid");
const timestamp = (value: Date | string) => new Date(value).getTime();
export function requireTelegramHandoffCode(value: unknown): asserts value is string {
  if (!isTelegramHandoffCode(value)) throw new P6DomainError("invalid_submission");
}
interface Handoff extends Record<string, unknown> {
  support_code: string; recovery_id: string | null; expires_at: Date | string; next_poll_at: Date | string;
}
interface Binding extends Record<string, unknown> {
  attempt_id: string; next_version: number; expires_at: Date | string; capability_version: number;
  capability_expires_at: Date | string | null; capability_consumed_at: Date | string | null;
  state: string; payment_state: string; status: string; receipt_delivery_mode: string;
}
export type TelegramHandoffResult =
  | { readonly state: "pending"; readonly retryAfterSeconds: number }
  | { readonly state: "ready"; readonly reference: string; readonly proofUpload: { readonly capability: string; readonly expiresAt: string } };

export class TelegramRecoveryHandoff {
  public constructor(private readonly database: SqlExecutor, private readonly capabilities: P6ProofCapabilityService, private readonly now: () => number = Date.now) {}

  /** Creation performs NO order lookup. Unknown syntactically valid references produce the same pending shape. Global SQL admission is mandatory; edge/per-client admission remains an HTTP integration gate. */
  public async create(reference: string): Promise<{ readonly supportCode: string; readonly browserSecret: string; readonly expiresAt: string; readonly pollAfterSeconds: number }> {
    if (!isP6OrderReference(reference)) throw new P6DomainError("invalid_submission");
    for (let attempt = 0; attempt < 5; attempt++) {
      const browserSecret = [...crypto.getRandomValues(new Uint8Array(32))].map((n) => n.toString(16).padStart(2, "0")).join("");
      const digest = await this.digest(browserSecret);
      const raw = [...crypto.getRandomValues(new Uint8Array(12))].map((n) => CODE_ALPHABET[n & 31]!).join("");
      const supportCode = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
      const at = this.now(); const expiresAt = new Date(at + TELEGRAM_HANDOFF_TTL_MS).toISOString();
      const result = await this.admittedInsert(`INSERT INTO telegram_recovery_handoffs
        (support_code,secret_sha256,order_reference,created_at,expires_at,next_poll_at)
        VALUES ($1,$2,$3,$4,$5,$4) ON CONFLICT DO NOTHING RETURNING support_code;`, [supportCode, digest, reference, new Date(at).toISOString(), expiresAt]);
      if (result.rows[0]) return { supportCode, browserSecret, expiresAt, pollAfterSeconds: TELEGRAM_HANDOFF_POLL_MS / 1000 };
    }
    throw new P6DomainError("service_unavailable");
  }

  /** INSIDE staff recovery transaction, AFTER attempt/order locks. Code only locates a pending handoff, never authorizes recovery itself. */
  public async lockPending(code: string, reference: string): Promise<void> {
    requireTelegramHandoffCode(code);
    const row = (await this.database.query<Handoff>("SELECT * FROM telegram_recovery_handoffs WHERE support_code = $1 AND order_reference = $2 FOR UPDATE;", [code, reference])).rows[0];
    if (!row || row.recovery_id !== null) throw new P6DomainError("invalid_transition");
    if (timestamp(row.expires_at) <= this.now()) throw new P6DomainError("capability_expired");
  }
  /** INSIDE the SAME recovery transaction; SQL rejects rebind/mismatched order/generation/expired authorization. */
  public async bind(code: string, recoveryId: string): Promise<void> {
    const result = await this.database.query<{ support_code: string }>(`UPDATE telegram_recovery_handoffs SET recovery_id = $2
      WHERE support_code = $1 AND recovery_id IS NULL AND expires_at > $3 RETURNING support_code;`, [code, recoveryId, new Date(this.now()).toISOString()]);
    if (!result.rows[0]) throw new P6DomainError("invalid_transition");
  }

  /** High-entropy browser secret ONLY; replay returns the SAME original capability, never renews expiry or rotates an attempt. */
  public async redeem(reference: string, browserSecret: string): Promise<TelegramHandoffResult> {
    if (!isP6OrderReference(reference) || !isTelegramHandoffSecret(browserSecret)) throw invalid();
    const digest = await this.digest(browserSecret);
    return await withinTransaction(this.database, async () => {
      const first = (await this.database.query<Handoff>("SELECT * FROM telegram_recovery_handoffs WHERE secret_sha256 = $1 AND order_reference = $2;", [digest, reference])).rows[0];
      if (!first) throw invalid();
      // Lock ordering is attempt+order BEFORE handoff, matching staff approval. Pending polling never takes an attempt lock.
      const binding = first.recovery_id === null ? undefined : (await this.database.query<Binding>(`SELECT a.id AS attempt_id,r.next_version,r.expires_at,a.capability_version,
        a.capability_expires_at,a.capability_consumed_at,a.state,o.payment_state,o.status,a.receipt_delivery_mode
        FROM telegram_receipt_recoveries r JOIN payment_attempts a ON a.id = r.payment_attempt_id JOIN orders o ON o.id = a.order_id
        WHERE r.id = $1 AND o.public_reference = $2 FOR UPDATE OF a, o;`, [first.recovery_id, reference])).rows[0];
      const row = (await this.database.query<Handoff>("SELECT * FROM telegram_recovery_handoffs WHERE secret_sha256 = $1 AND order_reference = $2 FOR UPDATE;", [digest, reference])).rows[0];
      if (!row) throw invalid();
      const at = this.now();
      if (timestamp(row.expires_at) <= at) throw new P6DomainError("capability_expired");
      const retryAfterSeconds = Math.max(1, Math.ceil((timestamp(row.next_poll_at) - at) / 1000));
      if (timestamp(row.next_poll_at) > at) return { state: "pending", retryAfterSeconds };
      await this.database.query("UPDATE telegram_recovery_handoffs SET next_poll_at = $2 WHERE support_code = $1;", [row.support_code, new Date(at + TELEGRAM_HANDOFF_POLL_MS).toISOString()]);
      // If approval committed while the initial pending read was waiting, defer to the next poll rather than invert locks.
      if (row.recovery_id === null || first.recovery_id === null) return { state: "pending", retryAfterSeconds: TELEGRAM_HANDOFF_POLL_MS / 1000 };
      if (!binding || row.recovery_id !== first.recovery_id || binding.receipt_delivery_mode !== "telegram"
        || binding.state !== binding.payment_state || ["completed", "cancelled"].includes(binding.status)
        || binding.capability_expires_at === null || timestamp(binding.capability_expires_at) !== timestamp(binding.expires_at)
        || !((Number(binding.capability_version) === Number(binding.next_version) && binding.capability_consumed_at === null && binding.state === "awaiting_proof")
          || (Number(binding.capability_version) === Number(binding.next_version) + 1 && binding.capability_consumed_at !== null
            && ["proof_reserved", "awaiting_manual_check", "paid", "rejected"].includes(binding.state)))) throw invalid();
      if (timestamp(binding.expires_at) <= this.now()) throw new P6DomainError("capability_expired");
      const proofUpload = await this.capabilities.issue({ attemptId: binding.attempt_id, orderReference: reference,
        capabilityVersion: Number(binding.next_version), expiresAt: new Date(binding.expires_at).toISOString() });
      if (timestamp(row.expires_at) <= this.now() || timestamp(binding.expires_at) <= this.now()) throw new P6DomainError("capability_expired");
      return { state: "ready", reference, proofUpload };
    });
  }
  /** Bounded, database-timed cleanup; caller binds the executor to the request/scheduled lifetime. No background task. */
  public async pruneExpired(): Promise<number> {
    const result = await this.database.query<{ removed: number }>("SELECT rf_prune_telegram_handoffs() AS removed;");
    return Number(result.rows[0]!.removed);
  }
  private async admittedInsert(statement: string, values: readonly unknown[]) {
    try { return await this.database.query<{ support_code: string }>(statement, values); }
    catch (error) {
      if (error !== null && typeof error === "object" && "code" in error && error.code === "RFH01") throw new P6DomainError("service_unavailable");
      throw error;
    }
  }
  private async digest(secret: string): Promise<string> {
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)))].map((n) => n.toString(16).padStart(2, "0")).join("");
  }
}
