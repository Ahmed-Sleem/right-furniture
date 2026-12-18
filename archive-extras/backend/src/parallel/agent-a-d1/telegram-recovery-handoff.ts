/** Native browser-secret recovery handoff. Phone correlation is never authority; no routes, login, background tasks or secret logging. */
import type { P6ProofCapabilityService } from "../../workflows/p6-capability.js";
import { isP6OrderReference } from "../../workflows/p6-reference.js";
import { TELEGRAM_HANDOFF_POLL_MS, TELEGRAM_HANDOFF_TTL_MS, isTelegramHandoffCode, isTelegramHandoffSecret } from "../../workflows/telegram-handoff-contract.js";
import type { TelegramHandoffResult } from "../../notifications/telegram-recovery-handoff.js";
import { batch, guard, guardOneChange, query, resultRows, statement, type D1DatabaseLike, type D1PreparedStatementLike } from "./binding.js";
import { numberField, safeNow, stringField } from "./common.js";
import { D1DomainError, D1ServiceUnavailableError } from "./errors.js";
import { epoch, iso, requireUuid } from "./identity.js";

const ALPHABET="0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const invalid=()=>new D1DomainError("capability_invalid");
async function digest(secret: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(secret)))].map((n)=>n.toString(16).padStart(2,"0")).join("");
}
const BINDING=`SELECT a.id,r.next_version,r.expires_at FROM telegram_receipt_recoveries r JOIN payment_attempts a ON a.id=r.payment_attempt_id JOIN orders o ON o.id=a.order_id
  WHERE r.id=? AND o.public_reference=? AND a.receipt_delivery_mode='telegram' AND a.state=o.payment_state AND o.status NOT IN ('completed','cancelled')
    AND a.capability_expires_at=r.expires_at AND r.expires_at>(SELECT now_ms FROM telegram_database_clock)
    AND ((a.capability_version=r.next_version AND a.capability_consumed_at IS NULL AND a.state='awaiting_proof')
      OR (a.capability_version=r.next_version+1 AND a.capability_consumed_at IS NOT NULL AND a.state IN ('proof_reserved','awaiting_manual_check','paid','rejected')))`;
export class D1TelegramRecoveryHandoff {
  public constructor(private readonly database: D1DatabaseLike, private readonly capabilities: P6ProofCapabilityService, private readonly now:()=>number=Date.now) {}
  /** No order lookup, including unknown well-shaped references. One mandatory DB trigger owns global admission. */
  public async create(reference: string): Promise<{readonly supportCode:string;readonly browserSecret:string;readonly expiresAt:string;readonly pollAfterSeconds:number}> {
    if(!isP6OrderReference(reference)) throw new D1DomainError("invalid_submission");
    for(let attempt=0;attempt<5;attempt++) {
      const browserSecret=[...crypto.getRandomValues(new Uint8Array(32))].map((n)=>n.toString(16).padStart(2,"0")).join("");
      const secretHash=await digest(browserSecret), raw=[...crypto.getRandomValues(new Uint8Array(12))].map((n)=>ALPHABET[n&31]!).join("");
      const supportCode=`${raw.slice(0,4)}-${raw.slice(4,8)}-${raw.slice(8)}`;
      const results=await batch(this.database,[statement(this.database,`INSERT INTO telegram_recovery_handoffs(support_code,secret_sha256,order_reference,created_at,expires_at,next_poll_at)
        SELECT ?,?,?,now_ms,now_ms+${TELEGRAM_HANDOFF_TTL_MS},now_ms FROM telegram_database_clock WHERE true ON CONFLICT DO NOTHING RETURNING support_code,expires_at;`,[supportCode,secretHash,reference])]);
      const rows=resultRows(results[0]); if(rows.length>1) throw new D1ServiceUnavailableError();
      if(rows.length) {
        if(rows[0]!.support_code!==supportCode) throw new D1ServiceUnavailableError();
        return {supportCode,browserSecret,expiresAt:iso(numberField(rows[0]!.expires_at)),pollAfterSeconds:TELEGRAM_HANDOFF_POLL_MS/1000};
      }
    }
    throw new D1DomainError("service_unavailable");
  }
  /** Append INSIDE the recovery batch; do not execute separately. No browser secret or upload credential in staff response. */
  public bindStatements(code: string, reference: string, recoveryId: string, at: number): readonly D1PreparedStatementLike[] {
    if(!isTelegramHandoffCode(code) || !isP6OrderReference(reference)) throw new D1DomainError("invalid_submission");
    requireUuid(recoveryId); safeNow(at);
    return [statement(this.database,`UPDATE telegram_recovery_handoffs SET recovery_id=? WHERE support_code=? AND order_reference=? AND recovery_id IS NULL
      AND expires_at>? AND expires_at>(SELECT now_ms FROM telegram_database_clock);`,[recoveryId,code,reference,at]),guardOneChange(this.database,"invalid_transition")];
  }
  /** Secret-scoped, DB-timed poll CAS. Repeated ready responses sign the SAME original expiry/version, never renew it. */
  public async redeem(reference: string, browserSecret: string): Promise<TelegramHandoffResult> {
    if(!isP6OrderReference(reference) || !isTelegramHandoffSecret(browserSecret)) throw invalid();
    const hash=await digest(browserSecret);
    const results=await batch(this.database,[statement(this.database,`UPDATE telegram_recovery_handoffs SET next_poll_at=(SELECT now_ms+${TELEGRAM_HANDOFF_POLL_MS} FROM telegram_database_clock)
      WHERE secret_sha256=? AND order_reference=? AND expires_at>(SELECT now_ms FROM telegram_database_clock)
        AND next_poll_at<=(SELECT now_ms FROM telegram_database_clock) RETURNING support_code,recovery_id,expires_at;`,[hash,reference])]);
    const rows=resultRows(results[0]); if(rows.length>1) throw new D1ServiceUnavailableError();
    if(!rows.length) {
      const current=await query(this.database,`SELECT expires_at,next_poll_at,(SELECT now_ms FROM telegram_database_clock) AS at FROM telegram_recovery_handoffs WHERE secret_sha256=? AND order_reference=?;`,[hash,reference]);
      if(current.length!==1) throw invalid();
      const row=current[0]!, at=numberField(row.at);
      if(numberField(row.expires_at)<=at) throw new D1DomainError("capability_expired");
      return {state:"pending",retryAfterSeconds:Math.max(1,Math.ceil((numberField(row.next_poll_at)-at)/1000))};
    }
    const h=rows[0]!; stringField(h,"support_code");numberField(h.expires_at);
    if(h.recovery_id===null) return {state:"pending",retryAfterSeconds:TELEGRAM_HANDOFF_POLL_MS/1000};
    const recoveryId=stringField(h,"recovery_id"), bindings=await query(this.database,BINDING,[recoveryId,reference]);
    if(bindings.length!==1) throw invalid();
    const b=bindings[0]!, expiry=numberField(b.expires_at), version=numberField(b.next_version), id=requireUuid(stringField(b,"id"));
    if(expiry<=safeNow(this.now())) throw new D1DomainError("capability_expired");
    const proofUpload=await this.capabilities.issue({attemptId:id,orderReference:reference,capabilityVersion:version,expiresAt:iso(expiry)});
    if(epoch(proofUpload.expiresAt)!==expiry) throw new D1ServiceUnavailableError();
    await batch(this.database,[guard(this.database,"capability_invalid",`NOT EXISTS(${BINDING}) OR NOT EXISTS(SELECT 1 FROM telegram_recovery_handoffs WHERE secret_sha256=? AND order_reference=? AND recovery_id=? AND expires_at>(SELECT now_ms FROM telegram_database_clock))`,[recoveryId,reference,hash,reference,recoveryId])]);
    if(expiry<=safeNow(this.now())) throw new D1DomainError("capability_expired");
    return {state:"ready",reference,proofUpload};
  }
  /** Fixed100-row database-timed cleanup. Never removes live handoffs or receipt/recovery/event/audit/order history. */
  public async pruneExpired(): Promise<number> {
    const results=await batch(this.database,[statement(this.database,`DELETE FROM telegram_recovery_handoffs WHERE support_code IN (
      SELECT support_code FROM telegram_recovery_handoffs WHERE expires_at<=(SELECT now_ms FROM telegram_database_clock) ORDER BY expires_at,support_code LIMIT 100
    ) RETURNING support_code;`)]);
    const rows=resultRows(results[0]); if(rows.length>100) throw new D1ServiceUnavailableError();
    for(const row of rows) if(!isTelegramHandoffCode(row.support_code)) throw new D1ServiceUnavailableError();
    return rows.length;
  }
}
