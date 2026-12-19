/** Native Telegram receipt/recovery commands. Atomic D1 guards, shared transport/signer; no routes, image inspection, bytes store or payment approval. */
import { readTelegramStaffReceipt } from "./telegram-receipt-staff.js";
import { batch, guard, guardOneChange, query, statement, type D1DatabaseLike, type D1PreparedStatementLike } from "./binding.js";
import { assertIncrementable, assertMutationContext, auditInsert, eventInsert, idempotencyClaim, invalidSubmission, numberField, safeNow, stringField } from "./common.js";
import { D1DomainError, D1ServiceUnavailableError } from "./errors.js";
import { epoch, iso, newUuid, requireUuid } from "./identity.js";
import { D1TelegramDeliveryLedger, telegramEnqueueStatements } from "./telegram-ledger.js";
import { D1TelegramRecoveryHandoff } from "./telegram-recovery-handoff.js";
import { telegramOrderTarget, type TelegramOrderTarget } from "../../notifications/telegram-events.js";
import { formatTelegramOrder } from "../../notifications/telegram-order.js";
import { deliverTelegramPart } from "../../notifications/telegram-ledger.js";
import type { TelegramReceiptProgress } from "../../notifications/telegram-receipt.js";
import { TELEGRAM_LIMITS, type TelegramSender } from "../../notifications/telegram-transport.js";
import { P6ProofCapabilityService, type P6ProofCapabilityClaims } from "../../workflows/p6-capability.js";
import { requireIdempotencyKey } from "../../workflows/p4-validation.js";
import { parseTelegramReceiptRecovery } from "../../workflows/p6-validation.js";
import { isP6ReviewCode } from "../../workflows/p6-review.js";
import { isP6OrderReference } from "../../workflows/p6-reference.js";
import type { P6MutationContext } from "../../workflows/p6-repository.js";
import type { P5OrderDetail } from "../../workflows/p5-repository.js";

interface Attempt extends Record<string, unknown> {
  id: string; order_id: string; public_reference: string; revision: number; status: string;
  method: string; payment_method: string; state: string; payment_state: string; receipt_delivery_mode: string;
  amount_piastres: number; total_piastres: number; currency: string; manual_reference: string;
  capability_version: number; capability_expires_at: number | null; capability_consumed_at: number | null; manual_instructions_snapshot: string | null;
}
interface Receipt extends Record<string, unknown> {
  event_id: string; destination: string; state: string; capability_version: number; capability_expires_at: number; byte_size: number; transport_sha256: string;
}
const bad = () => new D1DomainError("capability_invalid");
const SYSTEM_REQUEST = "rf_telegram_receipt_system_0001";
/** Shared opaque SHA256 replay identity; not OCR/type/signature/authenticity or malware inspection. */
export async function telegramTransportDigest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((n) => n.toString(16).padStart(2, "0")).join("");
}

export class D1TelegramReceiptWorkflow {
  private readonly target: TelegramOrderTarget;
  private readonly ledger: D1TelegramDeliveryLedger;
  public constructor(private readonly database: D1DatabaseLike, private readonly capabilities: P6ProofCapabilityService,
    private readonly orders: { getOrder(id: string): Promise<P5OrderDetail> }, target: TelegramOrderTarget,
    private readonly sender: TelegramSender, private readonly now: () => number = Date.now) {
    this.target = telegramOrderTarget(target);
    if (sender.destination !== this.target.destination) throw new D1ServiceUnavailableError();
    this.ledger = new D1TelegramDeliveryLedger(database, now);
  }
  private async claims(capability: string, reference: string): Promise<P6ProofCapabilityClaims> {
    if (typeof capability !== "string" || !isP6OrderReference(reference)) throw bad();
    const result = await this.capabilities.verify(capability, { orderReference: reference });
    if (result.kind === "expired") throw new D1DomainError("capability_expired");
    if (result.kind !== "valid" || result.claims.capabilityVersion > 2147483645) throw bad();
    return result.claims;
  }
  private async attempt(id: string): Promise<Attempt> {
    const rows = await query<Attempt>(this.database, `SELECT a.*,o.public_reference,o.payment_method,o.payment_state,o.total_piastres,o.revision,o.status
      FROM payment_attempts a JOIN orders o ON o.id=a.order_id WHERE a.id=?;`, [requireUuid(id)]);
    if (!rows.length) throw new D1DomainError("not_found");
    if (rows.length !== 1) throw new D1ServiceUnavailableError();
    const row = rows[0]!;
    for (const field of ["id","order_id","public_reference","method","payment_method","state","payment_state","receipt_delivery_mode","currency","status"]) stringField(row, field);
    for (const field of ["revision","amount_piastres","total_piastres","capability_version"]) numberField(row[field]);
    if (row.capability_expires_at !== null) numberField(row.capability_expires_at);
    if (row.capability_consumed_at !== null) numberField(row.capability_consumed_at);
    if (row.manual_instructions_snapshot !== null) stringField(row,"manual_instructions_snapshot");
    if (row.method!=="instapay" || row.payment_method!=="instapay" || row.receipt_delivery_mode!=="telegram"
      || row.currency!=="EGP" || row.amount_piastres<=0 || row.amount_piastres!==row.total_piastres
      || !isP6ReviewCode(row.manual_reference) || !isP6OrderReference(row.public_reference)
      || !["new","contacted","confirmed","completed","cancelled"].includes(row.status)
      || !["awaiting_proof","proof_reserved","awaiting_manual_check","paid","rejected"].includes(row.state)
      || row.capability_version>2147483646 || row.state!==row.payment_state) throw bad();
    return row;
  }
  private async receipt(attempt: Attempt, version: number): Promise<Receipt | undefined> {
    const rows = await query<Receipt>(this.database, "SELECT * FROM telegram_current_receipts WHERE payment_attempt_id=? AND capability_version=?;", [attempt.id, version]);
    if (rows.length>1) throw new D1ServiceUnavailableError();
    const row=rows[0];
    if (row) {
      for (const field of ["event_id","destination","state","transport_sha256"]) stringField(row,field);
      for (const field of ["capability_version","capability_expires_at","byte_size"]) numberField(row[field]);
      if (row.destination!==this.target.destination || row.capability_version!==version || row.capability_expires_at!==attempt.capability_expires_at
        || !["pending","accepted"].includes(row.state) || !/^[a-f0-9]{64}$/u.test(row.transport_sha256) || row.byte_size<1 || row.byte_size>TELEGRAM_LIMITS.fileBytes) throw bad();
    }
    return row;
  }
  private assertClaims(attempt: Attempt, claims: P6ProofCapabilityClaims, receipt: Receipt | undefined): void {
    if (attempt.public_reference!==claims.orderReference || attempt.capability_expires_at!==epoch(claims.expiresAt)
      || epoch(claims.expiresAt)<=safeNow(this.now())) throw bad();
    if (!receipt && (attempt.capability_version!==claims.capabilityVersion || attempt.capability_consumed_at!==null
      || attempt.state!=="awaiting_proof")) throw bad();
  }
  private events(orderId: string, eventId: string, type: string, at: number, context?: P6MutationContext, note: string | null=null): readonly D1PreparedStatementLike[] {
    const requestId=context?.requestId??SYSTEM_REQUEST, actorId=context?.actorId??null;
    return [eventInsert(this.database,{id:eventId,orderId,type,actorId,requestId,note,createdAt:at}),
      auditInsert(this.database,{id:newUuid(at),actorId,action:type,entityType:"order",entityId:orderId,requestId,metadata:{},createdAt:at})];
  }

  /** One admitted part per invocation. All bytes remain transient; DB stores only byte count+transport hash. */
  public async submit(capability: string, reference: string, key: string, bytes: Uint8Array, signal?: AbortSignal): Promise<TelegramReceiptProgress> {
    signal?.throwIfAborted();
    const claims=await this.claims(capability,reference);
    if (!(bytes instanceof Uint8Array) || bytes.length<1 || bytes.length>TELEGRAM_LIMITS.fileBytes) throw new D1DomainError("invalid_submission");
    try { requireIdempotencyKey(key); } catch { throw new D1DomainError("invalid_submission"); }
    const transient=new Uint8Array(bytes), digest=await telegramTransportDigest(transient);
    let eventId: string | undefined;
    // One bounded retry closes concurrent first-submit CAS races without duplicate manifests/events.
    for (let retry=0; retry<2; retry++) {
      try { eventId=await this.reserve(claims,key,transient.length,digest); break; }
      catch (error) { if (retry===1 || !(error instanceof D1DomainError) || !["revision_conflict","capability_invalid","idempotency_conflict"].includes(error.code)) throw error; }
    }
    if (eventId===undefined) throw new D1ServiceUnavailableError();
    signal?.throwIfAborted();
    const before=await this.check(capability,reference);
    if (before.state==="sent" || before.state==="failed") return before;
    await deliverTelegramPart(this.ledger,this.sender,this.target.destination,{eventId,bytes:transient,...(signal===undefined?{}:{signal})});
    return await this.check(capability,reference);
  }
  private async reserve(claims: P6ProofCapabilityClaims, key: string, size: number, digest: string): Promise<string> {
    const a=await this.attempt(claims.attemptId), r=await this.receipt(a,claims.capabilityVersion); this.assertClaims(a,claims,r);
    if (r && (r.byte_size!==size || r.transport_sha256!==digest)) throw new D1DomainError("idempotency_conflict");
    const at=safeNow(this.now()), event=r?.event_id??newUuid(at), expiry=epoch(claims.expiresAt);
    const claim=idempotencyClaim(this.database,{id:newUuid(at),scope:"telegram-receipt",route:"instapay-receipt",key,
      fingerprint:JSON.stringify({...claims,destination:this.target.destination,byteSize:size,transportSha256:digest}),
      safeResponseReference:event,now:at,ttlSeconds:(expiry-at)/1000,expiresAt:expiry});
    const statements: D1PreparedStatementLike[]=[claim.insert,claim.validate,
      guard(this.database,"capability_expired","? <= (SELECT now_ms FROM telegram_database_clock)",[expiry]),
      guard(this.database,"idempotency_conflict",
      "NOT EXISTS(SELECT 1 FROM idempotency_keys WHERE scope='telegram-receipt' AND route='instapay-receipt' AND idempotency_key=? AND safe_response_reference=?)",[key,event])];
    if (r) {
      statements.push(guard(this.database,"capability_invalid",`NOT EXISTS(SELECT 1 FROM telegram_current_receipts WHERE event_id=? AND destination=? AND capability_version=? AND capability_expires_at=? AND byte_size=? AND transport_sha256=?)`,[event,this.target.destination,claims.capabilityVersion,expiry,size,digest]));
    } else {
      assertIncrementable(a.revision); if (!a.manual_instructions_snapshot || ["completed","cancelled"].includes(a.status)) throw new D1DomainError("invalid_transition");
      const order=await this.orders.getOrder(a.order_id);
      if (order.id!==a.order_id || order.reference!==claims.orderReference || order.revision!==a.revision) throw new D1DomainError("revision_conflict");
      statements.push(statement(this.database,`UPDATE payment_attempts SET state='proof_reserved',capability_version=capability_version+1,capability_consumed_at=?,updated_at=?
        WHERE id=? AND receipt_delivery_mode='telegram' AND state='awaiting_proof' AND capability_version=? AND capability_expires_at=?
          AND capability_expires_at>? AND capability_consumed_at IS NULL AND EXISTS(SELECT 1 FROM orders WHERE id=payment_attempts.order_id AND revision=? AND status NOT IN ('completed','cancelled') AND payment_state='awaiting_proof');`,[at,at,a.id,claims.capabilityVersion,expiry,at,a.revision]),guardOneChange(this.database,"capability_invalid"));
      statements.push(statement(this.database,"UPDATE orders SET payment_state='proof_reserved',revision=revision+1,updated_at=? WHERE id=? AND revision=?;",[at,a.order_id,a.revision]),guardOneChange(this.database,"revision_conflict"));
      statements.push(...this.events(a.order_id,event,"instapay_receipt_forwarding_requested",at));
      const texts=formatTelegramOrder({order:{...order,paymentState:"proof_reserved",revision:a.revision+1},eventId:event,event:"instapay_receipt_forwarding_requested",occurredAt:iso(at),transferCode:a.manual_reference,dashboardOrigin:this.target.dashboardOrigin});
      statements.push(...telegramEnqueueStatements(this.database,event,this.target.destination,texts,at,`Order ${claims.orderReference}\nTransfer code: ${a.manual_reference}\nReceipt for staff review. Not payment confirmation.`));
      statements.push(statement(this.database,`INSERT INTO telegram_receipts(payment_attempt_id,event_id,destination,capability_version,capability_expires_at,byte_size,transport_sha256) VALUES(?,?,?,?,?,?,?);`,[a.id,event,this.target.destination,claims.capabilityVersion,expiry,size,digest]));
    }
    statements.push(guard(this.database,"capability_expired","? <= (SELECT now_ms FROM telegram_database_clock)",[expiry]));
    await batch(this.database,statements); return event;
  }
  public async check(capability: string, reference: string): Promise<TelegramReceiptProgress> {
    const claims=await this.claims(capability,reference);
    for (let retry=0; retry<2; retry++) {
      const a=await this.attempt(claims.attemptId), r=await this.receipt(a,claims.capabilityVersion); this.assertClaims(a,claims,r);
      if (!r) return {state:"pending",acceptedParts:0,totalParts:0};
      const progress=await this.ledger.status(r.event_id,r.destination);
      if (!progress) throw new D1ServiceUnavailableError();
      if (r.state==="accepted" || progress.state==="accepted") {
        try { await this.finalize(a,r); return {state:"sent",acceptedParts:progress.accepted,totalParts:progress.parts}; }
        catch (error) { if (retry===0 && error instanceof D1DomainError && error.code==="revision_conflict") continue; throw error; }
      }
      const state=progress.state==="dead"?"failed":progress.state==="unknown"?"uncertain":progress.state;
      return {state,acceptedParts:progress.accepted,totalParts:progress.parts,...(state==="retry"?{retryAfterSeconds:await this.ledger.retryAfterSeconds(r.event_id,r.destination)}:{})};
    }
    throw new D1ServiceUnavailableError();
  }
  private async finalize(a: Attempt, r: Receipt, context?: P6MutationContext): Promise<boolean> {
    const at=safeNow(this.now());
    const exists=await query(this.database,"SELECT event_id FROM telegram_complete_manifests WHERE event_id=? AND destination=?;",[r.event_id,r.destination]);
    if (exists.length!==1) throw new D1DomainError("invalid_transition");
    if (r.state==="accepted") {
      await batch(this.database,[guard(this.database,"revision_conflict",`NOT EXISTS(SELECT 1 FROM telegram_current_receipts WHERE event_id=? AND state='accepted')
        OR NOT EXISTS(SELECT 1 FROM orders WHERE id=? AND revision=?) OR NOT EXISTS(SELECT 1 FROM payment_attempts WHERE id=? AND state=?)`,[r.event_id,a.order_id,a.revision,a.id,a.state])]);
      return false;
    }
    assertIncrementable(a.revision);
    await batch(this.database,[
      statement(this.database,"UPDATE telegram_receipts SET state='accepted',accepted_at=? WHERE event_id=? AND state='pending';",[at,r.event_id]),guardOneChange(this.database,"revision_conflict"),
      statement(this.database,"UPDATE payment_attempts SET state='awaiting_manual_check',updated_at=? WHERE id=? AND state='proof_reserved';",[at,a.id]),guardOneChange(this.database,"revision_conflict"),
      statement(this.database,"UPDATE orders SET payment_state='awaiting_manual_check',revision=revision+1,updated_at=? WHERE id=? AND revision=? AND payment_state='proof_reserved';",[at,a.order_id,a.revision]),guardOneChange(this.database,"revision_conflict"),
      ...this.events(a.order_id,newUuid(at),"instapay_receipt_forwarded",at,context),
    ]); return true;
  }
  /** Protected metadata/history read only; no status finalization, sender call or capability issuance. */
  public async readStaffReceipt(id: string) { return await readTelegramStaffReceipt(this.database, id, this.target.destination, safeNow(this.now())); }
  public async reconcileForStaff(id: string, expectedRevision: number, context: P6MutationContext): Promise<{readonly paymentState:"awaiting_manual_check";readonly revision:number}> {
    assertMutationContext(context); assertIncrementable(expectedRevision,"invalid_submission");
    const a=await this.attempt(id); if (a.revision!==expectedRevision) throw new D1DomainError("revision_conflict");
    const r=await this.receipt(a,a.capability_version-1);
    if (!r || !["proof_reserved","awaiting_manual_check"].includes(a.state)) throw new D1DomainError("invalid_transition");
    const changed=await this.finalize(a,r,context); return {paymentState:"awaiting_manual_check",revision:expectedRevision+(changed?1:0)};
  }
  public async recoverForStaff(id: string, input: unknown, context: P6MutationContext) { return this.recover(id,input,context); }
  public async createRecoveryHandoff(reference: string) { return new D1TelegramRecoveryHandoff(this.database,this.capabilities,this.now).create(reference); }
  public async redeemRecoveryHandoff(reference: string, secret: string) { return new D1TelegramRecoveryHandoff(this.database,this.capabilities,this.now).redeem(reference,secret); }
  public async authorizeRecoveryHandoff(id: string, code: string, input: unknown, context: P6MutationContext): Promise<{readonly paymentState:"awaiting_proof";readonly revision:number}> {
    const result=await this.recover(id,input,context,code); return {paymentState:result.paymentState,revision:result.revision};
  }
  private async recover(id: string, input: unknown, context: P6MutationContext, code?: string): Promise<{readonly paymentState:"awaiting_proof";readonly revision:number;readonly proofUpload:{readonly capability:string;readonly expiresAt:string}}> {
    assertMutationContext(context); let parsed: ReturnType<typeof parseTelegramReceiptRecovery>;
    try { parsed=parseTelegramReceiptRecovery(input); } catch(error) { return invalidSubmission(error); }
    assertIncrementable(parsed.expectedRevision,"invalid_submission");
    const a=await this.attempt(id); if (a.revision!==parsed.expectedRevision) throw new D1DomainError("revision_conflict");
    if (!["awaiting_proof","proof_reserved","rejected"].includes(a.state) || ["completed","cancelled"].includes(a.status)
      || !a.manual_instructions_snapshot || a.capability_expires_at===null || a.capability_version<1 || a.capability_version>=2147483645) throw new D1DomainError("invalid_transition");
    const r=await this.receipt(a,a.capability_version-1);
    const version=a.capability_version+1, upload=await this.capabilities.issue({attemptId:a.id,orderReference:a.public_reference,capabilityVersion:version});
    const at=safeNow(this.now()), recoveryId=newUuid(at), expiry=epoch(upload.expiresAt);
    const order=await this.orders.getOrder(a.order_id); if(order.revision!==a.revision || order.id!==a.order_id || order.reference!==a.public_reference) throw new D1DomainError("revision_conflict");
    const statements: D1PreparedStatementLike[]=[
      guard(this.database,"revision_conflict","NOT EXISTS(SELECT 1 FROM orders WHERE id=? AND revision=?)",[a.order_id,a.revision]),
      ...this.events(a.order_id,recoveryId,"instapay_receipt_recovery_authorized",at,context,parsed.reason),
      statement(this.database,`INSERT INTO telegram_receipt_recoveries(id,payment_attempt_id,expected_revision,previous_version,next_version,expires_at,previous_event_id,previous_state,reason,actor_id,request_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?);`,[recoveryId,a.id,a.revision,a.capability_version,version,expiry,r?.event_id??null,a.state,parsed.reason,context.actorId,context.requestId,at]),
      statement(this.database,"UPDATE payment_attempts SET state='awaiting_proof',capability_version=?,capability_expires_at=?,capability_consumed_at=NULL,updated_at=? WHERE id=? AND capability_version=?;",[version,expiry,at,a.id,a.capability_version]),guardOneChange(this.database,"revision_conflict"),
      statement(this.database,"UPDATE orders SET payment_state='awaiting_proof',revision=revision+1,updated_at=? WHERE id=? AND revision=?;",[at,a.order_id,a.revision]),guardOneChange(this.database,"revision_conflict"),
    ];
    const texts=formatTelegramOrder({order:{...order,paymentState:"awaiting_proof",revision:a.revision+1},eventId:recoveryId,event:"instapay_receipt_recovery_authorized",occurredAt:iso(at),transferCode:a.manual_reference,dashboardOrigin:this.target.dashboardOrigin});
    statements.push(...telegramEnqueueStatements(this.database,recoveryId,this.target.destination,texts,at));
    if(code!==undefined) statements.push(...new D1TelegramRecoveryHandoff(this.database,this.capabilities,this.now).bindStatements(code,a.public_reference,recoveryId,at));
    await batch(this.database,statements); return {paymentState:"awaiting_proof",revision:a.revision+1,proofUpload:upload};
  }
}
