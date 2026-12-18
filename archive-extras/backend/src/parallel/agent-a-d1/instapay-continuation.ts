/** Native fresh-order transaction participant. No public lookup, renewal, route or private image store. */
import { L4InstapayReceiptService, type L4InstapayReceiptRow, type L4InstapayContinuation } from "../../workflows/l4-instapay-receipt.js";
import { guard, query, statement, type D1DatabaseLike, type D1PreparedStatementLike } from "./binding.js";
import { D1ServiceUnavailableError } from "./errors.js";
import { safeNow } from "./common.js";
import { iso,requireUuid } from "./identity.js";
export type NativeInitialInstapay=Awaited<ReturnType<L4InstapayReceiptService["prepareInitial"]>>;
export function initializeInstapayStatements(db:D1DatabaseLike,initial:NativeInitialInstapay,claimId:string,now:number):readonly D1PreparedStatementLike[] {
  requireUuid(initial.attemptId);requireUuid(initial.orderId);requireUuid(claimId);safeNow(now);
  const expiry=Date.parse(initial.expiresAt),snapshot=JSON.stringify(initial.instructions);
  if(!Number.isSafeInteger(expiry)||expiry<=now)throw new D1ServiceUnavailableError();
  return [statement(db,`UPDATE payment_attempts SET capability_version=1,capability_expires_at=?,manual_instructions_snapshot=?,updated_at=?
    WHERE id=? AND order_id=? AND method='instapay' AND state='awaiting_proof' AND capability_version=0
      AND capability_expires_at IS NULL AND capability_consumed_at IS NULL AND manual_instructions_snapshot IS NULL
      AND EXISTS(SELECT 1 FROM idempotency_keys WHERE id=?)
      AND EXISTS(SELECT 1 FROM orders WHERE id=payment_attempts.order_id AND public_reference=? AND payment_method='instapay' AND payment_state='awaiting_proof');`,
    [expiry,snapshot,now,initial.attemptId,initial.orderId,claimId,initial.reference]),
    guard(db,"service_unavailable",`EXISTS(SELECT 1 FROM idempotency_keys WHERE id=?) AND (changes()<>1 OR ?<=(SELECT now_ms FROM telegram_database_clock))`,[claimId,expiry])];
}
const SELECT=`SELECT a.id,o.public_reference,a.manual_reference,a.amount_piastres,o.total_piastres,a.currency,a.state,o.payment_state,
  a.capability_version,a.capability_expires_at,a.capability_consumed_at,a.manual_instructions_snapshot FROM payment_attempts a JOIN orders o ON o.id=a.order_id
  WHERE o.public_reference=? AND a.method='instapay' AND o.payment_method='instapay'`;
/** Only the repository's validated idempotent order-creation response may invoke this. Never a public reference lookup. */
export async function replayInstapayContinuation(db:D1DatabaseLike,service:L4InstapayReceiptService,reference:string,now:()=>number):Promise<L4InstapayContinuation> {
  const rows=await query(db,SELECT,[reference]);if(rows.length!==1)throw new D1ServiceUnavailableError();
  const stored=rows[0]!, expiry=stored.capability_expires_at;
  if(expiry!==null && (typeof expiry!=="number"||!Number.isSafeInteger(expiry)||expiry<0))throw new D1ServiceUnavailableError();
  if(typeof stored.capability_version!=="number"||!Number.isSafeInteger(stored.capability_version)||stored.capability_version<0)throw new D1ServiceUnavailableError();
  let snapshot:unknown=null;
  try {snapshot=stored.manual_instructions_snapshot===null?null:JSON.parse(stored.manual_instructions_snapshot as string);}catch{throw new D1ServiceUnavailableError();}
  let result:L4InstapayContinuation;
  try {result=await service.fromSnapshot({...stored,capability_expires_at:expiry===null?null:iso(expiry as number),manual_instructions_snapshot:snapshot} as L4InstapayReceiptRow,safeNow(now()));}
  catch{throw new D1ServiceUnavailableError();}
  // Signing may await WebCrypto. A concurrent reserve/recovery cannot turn replay into credential renewal.
  const after=await query(db,SELECT,[reference]);if(after.length!==1)throw new D1ServiceUnavailableError();
  if(JSON.stringify(after[0])!==JSON.stringify(stored)|| (result.kind==="awaiting_proof"&&Date.parse(result.proofUpload.expiresAt)<=safeNow(now())))return {kind:"support_required"};
  return result;
}
