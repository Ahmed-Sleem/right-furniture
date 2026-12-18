/** Actual local D1 receipt/recovery rules. All senders are synthetic; receipt bytes are deliberately not images. */
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { createD1Fixture, duplicateRows } from "./support/d1.js";
import { upgradeNativeBusinessSchema } from "../src/parallel/agent-a-d1/schema-upgrade.js";
import { D1TelegramReceiptWorkflow } from "../src/parallel/agent-a-d1/telegram-receipt.js";
import { D1TelegramRecoveryHandoff } from "../src/parallel/agent-a-d1/telegram-recovery-handoff.js";
import { D1TelegramDeliveryLedger } from "../src/parallel/agent-a-d1/telegram-ledger.js";
import { D1OrderRepository } from "../src/parallel/agent-a-d1/orders.js";
import { D1InstaPayRepository } from "../src/parallel/agent-a-d1/instapay.js";
import { D1DomainError, D1ServiceUnavailableError, type D1DomainErrorCode } from "../src/parallel/agent-a-d1/errors.js";
import { P6ProofCapabilityService } from "../src/workflows/p6-capability.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { parseP5OrderSubmission } from "../src/workflows/p5-validation.js";
import { TEST_P5_WORKFLOW_INPUT, p5OrderBody } from "./support/p5-fixtures.js";
import type { TelegramSender, TelegramOutcome } from "../src/notifications/telegram-transport.js";
import { withD1BusinessRequest } from "../src/adapters/d1-business-request.js";
import { withinReceiptLifetime, ReceiptOperationInterruptedError } from "../src/notifications/telegram-receipt-session.js";

const target={destination:"-1001234567890",dashboardOrigin:"https://staff.synthetic.test"};
const bytes=new Uint8Array([0,255,4,9]);const key="native-receipt-".padEnd(40,"x");
const context={actorId:"synthetic-staff",requestId:"rf_native_receipt_staff_0001"};
const code=(code:D1DomainErrorCode)=>(e:unknown)=>e instanceof D1DomainError && e.code===code;
async function fixture(options:{readonly mode?:"private"|"telegram";readonly outcome?:TelegramOutcome;readonly persist?:string}={}) {
  const local=await createD1Fixture({migrate:false,...(options.persist?{persist:options.persist}:{})});try {
    await upgradeNativeBusinessSchema(local.db,{profile:"telegram"});let time=Date.now();const now=()=>time;
    const capabilities=new P6ProofCapabilityService(new Uint8Array(32).fill(71),{now,ttlSeconds:3600});
    const repo=new D1OrderRepository(local.db,validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT),{now,...(options.mode==="private"?{}:{receiptDelivery:"telegram"})});
    const input=parseP5OrderSubmission(p5OrderBody("q".repeat(40),{payment_method:"instapay"})),quote=repo.quote(input);
    const receipt=await repo.createOrder(input,{catalogVersion:quote.catalogVersion,items:input.items,expiresAt:quote.expiresAt},"native-order-".padEnd(40,"x"),"rf_native_receipt_create_0001");
    const row=(await local.db.prepare("SELECT a.id,a.order_id FROM payment_attempts a").first<{id:string;order_id:string}>())!;
    const review=new D1InstaPayRepository(local.db,{now,telegramReceipts:true});
    const claims={attemptId:row.id,orderReference:receipt.reference,capabilityVersion:1,expiresAt:capabilities.expiresAt()};
    // Fixture-only initial snapshot: native selected-runtime fresh-order continuation is a separate unexposed composition gate.
    await local.db.prepare("UPDATE payment_attempts SET capability_version=1,capability_expires_at=?,manual_instructions_snapshot=? WHERE id=?").bind(Date.parse(claims.expiresAt),JSON.stringify({version:"synthetic-v1",recipientLabel:"Synthetic Recipient",recipientAddress:"receipt@synthetic.test"}),row.id).run();
    const upload=await capabilities.issue(claims);let sends=0;const sent:unknown[]=[];
    const sender:TelegramSender={destination:target.destination,async sendText(){sends++;return options.outcome??{kind:"accepted",messageId:sends};},async sendDocument(input){sends++;sent.push(input);return options.outcome??{kind:"accepted",messageId:sends,fileId:"synthetic-file-id"};}};
    const workflow=new D1TelegramReceiptWorkflow(local.db,capabilities,repo,target,sender,now), ledger=new D1TelegramDeliveryLedger(local.db,now);
    const submit=()=>workflow.submit(upload.capability,receipt.reference,key,bytes);
    const complete=async()=>{let progress=await submit();for(let n=0;n<64&&progress.state==="pending";n++){time+=3100;progress=await submit();}return progress;};
    const recoveryInput=async()=>({expected_revision:(await repo.getOrder(row.order_id)).revision,reason:"Customer phoned; allow replacement transport attempt",customer_contact_confirmed:true,duplicate_delivery_acknowledged:true});
    return {...local,now,advance:(ms:number)=>{time+=ms;},repo,review,workflow,ledger,capabilities,claims,upload,reference:receipt.reference,attemptId:row.id,orderId:row.order_id,submit,complete,recoveryInput,sender,sends:()=>sends,sent};
  } catch(error) {await local.mf.dispose();throw error;}
}

test("native receipt whole manifest, replay fingerprint and manual actual-funds review without private files",async()=>{
  const f=await fixture();try {
    const first=await f.submit();assert.equal(first.state,"pending");assert.ok(first.totalParts>=2);assert.ok(first.acceptedParts<first.totalParts);
    assert.equal((await f.review.getReviewAttempt(f.attemptId)).canConfirm,false);
    await assert.rejects(()=>f.workflow.submit(f.upload.capability,f.reference,key,new Uint8Array([2,3,4,5])),code("idempotency_conflict"));
    const done=await f.complete();assert.equal(done.state,"sent");assert.equal(done.acceptedParts,done.totalParts);
    const sends=f.sends();assert.equal((await f.submit()).state,"sent");assert.equal(f.sends(),sends);
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM telegram_receipts").first<{n:number}>())!.n,1);
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM proof_objects").first<{n:number}>())!.n,0);
    const summary=await f.review.getReviewAttempt(f.attemptId);assert.equal(summary.hasProof,false);assert.equal(summary.telegramReceiptForwarded,true);assert.equal(summary.canConfirm,true);assert.equal(summary.canReject,true);
    const list=await f.review.listReviewAttempts({state:"all",limit:20});assert.equal(list.items[0]!.attemptId,f.attemptId);
    await assert.rejects(()=>f.review.getPrivateProof(f.attemptId),code("not_found"));
    await assert.rejects(()=>f.review.confirmInstapay(f.attemptId,summary.revision,context,{externalMatchConfirmed:true,transferCode:summary.transferCode,amountPiastres:summary.expectedAmountPiastres+1}),code("invalid_transition"));
    const result=await f.review.confirmInstapay(f.attemptId,summary.revision,context,{externalMatchConfirmed:true,transferCode:summary.transferCode,amountPiastres:summary.expectedAmountPiastres});assert.equal(result.paymentState,"paid");
    await assert.rejects(()=>f.workflow.recoverForStaff(f.attemptId,awaitInput(summary.revision),context),code("revision_conflict"));
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM order_events WHERE event_type='instapay_receipt_forwarded'").first<{n:number}>())!.n,1);
    const schema=await f.db.prepare("PRAGMA table_info(telegram_receipts)").all<{name:string}>();assert.equal(schema.results.some(r=>/bytes|image|object_key/u.test(r.name)),false);
    await f.db.prepare("DROP VIEW telegram_database_clock").run();await f.db.prepare(`CREATE VIEW telegram_database_clock AS SELECT ${Date.parse(f.claims.expiresAt)+1} AS now_ms`).run();
    await assert.rejects(()=>f.submit(),code("capability_expired"));assert.equal(f.sends(),sends);
  } finally {await f.mf.dispose();}
});
function awaitInput(revision:number) {return {expected_revision:revision,reason:"Customer phoned for recovery",customer_contact_confirmed:true,duplicate_delivery_acknowledged:true};}

test("native receipt rejects wrong capability/reference/private mode, preabort, malformed rows and incompatible target",async()=>{
  const f=await fixture({mode:"private"});try {
    await assert.rejects(()=>f.submit(),code("capability_invalid"));
    await assert.rejects(()=>f.workflow.check(f.upload.capability,"RF-ORDER-UNKNOWN-0001"),code("capability_invalid"));
    await assert.rejects(()=>f.workflow.check("not-a-capability",f.reference),code("capability_invalid"));
    for(const invalidBytes of [new Uint8Array(),new Uint8Array(2097153)]) await assert.rejects(()=>f.workflow.submit(f.upload.capability,f.reference,key,invalidBytes),code("invalid_submission"));
    await assert.rejects(()=>f.workflow.submit(f.upload.capability,f.reference,"short",bytes),code("invalid_submission"));
    const abort=new AbortController();abort.abort();await assert.rejects(()=>f.workflow.submit(f.upload.capability,f.reference,key,bytes,abort.signal));
    assert.equal(f.sends(),0);assert.equal((await f.db.prepare("SELECT count(*) AS n FROM telegram_receipts").first<{n:number}>())!.n,0);
    assert.throws(()=>new D1TelegramReceiptWorkflow(f.db,f.capabilities,f.repo,{...target,destination:"-1001234567891"},f.sender,f.now),D1ServiceUnavailableError);
    const duplicate=new D1TelegramReceiptWorkflow(duplicateRows(f.db),f.capabilities,f.repo,target,f.sender,f.now);await assert.rejects(()=>duplicate.check(f.upload.capability,f.reference),D1ServiceUnavailableError);
  } finally {await f.mf.dispose();}
});

test("native receipt concurrent first submissions share one generation, manifest, claim and finalization",async()=>{
  const f=await fixture();try {
    const results=await Promise.allSettled([f.submit(),f.submit()]);assert.equal(results.filter(r=>r.status==="fulfilled").length,2);
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM telegram_receipts").first<{n:number}>())!.n,1);
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM order_events WHERE event_type='instapay_receipt_forwarding_requested'").first<{n:number}>())!.n,1);
    assert.equal(f.sends(),1);assert.equal((await f.complete()).state,"sent");
    const before=(await f.repo.getOrder(f.orderId)).revision;
    const states=await Promise.all([f.workflow.check(f.upload.capability,f.reference),f.workflow.check(f.upload.capability,f.reference)]);assert.ok(states.every(s=>s.state==="sent"));assert.equal((await f.repo.getOrder(f.orderId)).revision,before);
  } finally {await f.mf.dispose();}
});

test("native receipt generation recovery invalidates old sends and late acknowledgements while preserving history",async()=>{
  const f=await fixture({outcome:{kind:"unknown"}});try {
    assert.equal((await f.submit()).state,"uncertain");
    const old=(await f.db.prepare("SELECT event_id FROM telegram_receipts").first<{event_id:string}>())!.event_id;
    f.advance(10000);const lease=(await f.ledger.claim(target.destination,old,true))!;assert.ok(lease);
    await assert.rejects(async()=>f.workflow.recoverForStaff(f.attemptId,await f.recoveryInput(),context),code("invalid_transition"));
    f.advance(60000);const recovery=await f.workflow.recoverForStaff(f.attemptId,await f.recoveryInput(),context);assert.equal(recovery.paymentState,"awaiting_proof");
    assert.equal(await f.ledger.finish(lease,{kind:"accepted",messageId:44,...(lease.kind==="document"?{fileId:"late-file"}:{})}),false);
    assert.equal(await f.ledger.claim(target.destination,old,true),undefined);
    await assert.rejects(()=>f.workflow.check(f.upload.capability,f.reference),code("capability_invalid"));
    await assert.rejects(()=>f.submit(),code("capability_invalid"));
    assert.equal((await f.db.prepare("SELECT state FROM telegram_receipts WHERE event_id=?").bind(old).first<{state:string}>())!.state,"pending");
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM telegram_receipt_recoveries").first<{n:number}>())!.n,1);
    await assert.rejects(()=>f.db.prepare("DELETE FROM telegram_receipt_recoveries").run(),/immutable/);await assert.rejects(()=>f.db.prepare("DELETE FROM telegram_receipts").run(),/immutable/);
    f.advance(3100);const next=await f.workflow.submit(recovery.proofUpload.capability,f.reference,"new-generation-".padEnd(40,"x"),bytes);assert.equal(next.state,"uncertain");
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM telegram_receipts").first<{n:number}>())!.n,2);
  } finally {await f.mf.dispose();}
});

test("native receipt schema blocks fabricated completion, unsolicited recovery and partial acknowledgement",async()=>{
  const f=await fixture({outcome:{kind:"unknown"}});try {
    await f.submit();await assert.rejects(()=>f.db.prepare("UPDATE telegram_receipts SET state='accepted',accepted_at=?").bind(f.now()).run(),/invalid_transition/);
    await assert.rejects(()=>f.db.prepare("UPDATE payment_attempts SET state='awaiting_manual_check'").run(),/not complete/);
    await assert.rejects(()=>f.db.prepare("UPDATE payment_attempts SET state='awaiting_proof',capability_version=capability_version+1,capability_consumed_at=NULL").run(),/authority mutation|required/);
    await assert.rejects(()=>f.db.prepare("UPDATE orders SET payment_state='awaiting_manual_check'").run(),/mismatch/);
    await assert.rejects(()=>f.db.prepare("UPDATE payment_attempts SET capability_version=capability_version-1").run(),/authority mutation/);
    await assert.rejects(()=>f.db.prepare("UPDATE payment_attempts SET capability_expires_at=capability_expires_at+1").run(),/authority mutation/);
    assert.equal((await f.review.getReviewAttempt(f.attemptId)).canReject,false);
    const at=await f.recoveryInput();await f.db.prepare("CREATE TRIGGER native_recovery_fault BEFORE INSERT ON telegram_delivery_events WHEN NEW.event_id IN (SELECT id FROM telegram_receipt_recoveries) BEGIN SELECT RAISE(ABORT,'injected'); END").run();
    await assert.rejects(()=>f.workflow.recoverForStaff(f.attemptId,at,context),D1ServiceUnavailableError);
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM telegram_receipt_recoveries").first<{n:number}>())!.n,0);
    assert.equal((await f.repo.getOrder(f.orderId)).revision,at.expected_revision);
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM order_events WHERE event_type='instapay_receipt_recovery_authorized'").first<{n:number}>())!.n,0);
  } finally {await f.mf.dispose();}
});

test("native receipt staff reconcile saves complete provider evidence after capability expiry, then reject and recover",async()=>{
  const f=await fixture();try {
    await f.submit();const event=(await f.db.prepare("SELECT event_id FROM telegram_receipts").first<{event_id:string}>())!.event_id;
    for(let i=0;i<64;i++) {f.advance(3100);const p=await f.ledger.claim(target.destination,event,true);if(!p)break;assert.equal(await f.ledger.finish(p,{kind:"accepted",messageId:99,...(p.kind==="document"?{fileId:"synthetic-file-id"}:{})}),true);}
    const revision=(await f.repo.getOrder(f.orderId)).revision;
    await assert.rejects(async()=>f.workflow.recoverForStaff(f.attemptId,await f.recoveryInput(),context),code("invalid_transition"));
    f.advance(3600001);await assert.rejects(()=>f.workflow.check(f.upload.capability,f.reference),code("capability_expired"));
    const reconciled=await f.workflow.reconcileForStaff(f.attemptId,revision,context);assert.equal(reconciled.revision,revision+1);
    assert.deepEqual(await f.workflow.reconcileForStaff(f.attemptId,reconciled.revision,context),reconciled);
    await f.review.rejectInstapay(f.attemptId,reconciled.revision,"No matching external funds",context);
    const replacement=await f.workflow.recoverForStaff(f.attemptId,await f.recoveryInput(),context);assert.equal(replacement.paymentState,"awaiting_proof");
    assert.equal((await f.review.getReviewAttempt(f.attemptId)).canConfirm,false);
  } finally {await f.mf.dispose();}
});

test("native browser-secret handoff binds atomically, never exposes upload authority to staff and keeps original expiry",async()=>{
  const f=await fixture();try {
    const h=await f.workflow.createRecoveryHandoff(f.reference);assert.match(h.supportCode,/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);assert.equal(h.browserSecret.length,64);
    const stored=await f.db.prepare("SELECT * FROM telegram_recovery_handoffs").first();assert.ok(stored);assert.equal(JSON.stringify(stored).includes(h.browserSecret),false);
    await assert.rejects(()=>f.workflow.redeemRecoveryHandoff("RF-ORDER-UNKNOWN-0001",h.browserSecret),code("capability_invalid"));
    f.advance(1000);const input=await f.recoveryInput();const bound=await f.workflow.authorizeRecoveryHandoff(f.attemptId,h.supportCode,input,context);assert.deepEqual(Object.keys(bound).sort(),["paymentState","revision"]);
    const polls=await Promise.all([f.workflow.redeemRecoveryHandoff(f.reference,h.browserSecret),f.workflow.redeemRecoveryHandoff(f.reference,h.browserSecret)]);
    assert.equal(polls.filter(p=>p.state==="ready").length,1);assert.equal(polls.filter(p=>p.state==="pending").length,1);
    const ready=polls.find(p=>p.state==="ready")!;assert.equal(ready.state,"ready");if(ready.state!=="ready")throw new Error("not ready");
    assert.equal((await f.workflow.redeemRecoveryHandoff(f.reference,h.browserSecret)).state,"pending");
    // Advance only the test DB clock, not immutable live handoff timestamps.
    await f.db.prepare("DROP VIEW telegram_database_clock").run();await f.db.prepare(`CREATE VIEW telegram_database_clock AS SELECT ${Date.now()+5100} AS now_ms`).run();
    const again=await f.workflow.redeemRecoveryHandoff(f.reference,h.browserSecret);assert.equal(again.state,"ready");if(again.state!=="ready")throw new Error("not ready");assert.equal(again.proofUpload.expiresAt,ready.proofUpload.expiresAt);
    const verified=await f.capabilities.verify(again.proofUpload.capability,{orderReference:f.reference});assert.equal(verified.kind,"valid");if(verified.kind==="valid")assert.equal(verified.claims.capabilityVersion,f.claims.capabilityVersion+1);
    await assert.rejects(async()=>f.workflow.authorizeRecoveryHandoff(f.attemptId,h.supportCode,await f.recoveryInput(),context),code("invalid_transition"));
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM telegram_receipt_recoveries").first<{n:number}>())!.n,1);
  } finally {await f.mf.dispose();}
});

test("native handoff create has no order oracle and invalid binding rolls back recovery/event/revision",async()=>{
  const f=await fixture();try {
    const unknown=await f.workflow.createRecoveryHandoff("RF-ORDER-UNKNOWN-0001");const input=await f.recoveryInput();
    await assert.rejects(()=>f.workflow.authorizeRecoveryHandoff(f.attemptId,unknown.supportCode,input,context),code("invalid_transition"));
    assert.equal((await f.repo.getOrder(f.orderId)).revision,input.expected_revision);
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM telegram_receipt_recoveries").first<{n:number}>())!.n,0);
    const handoff=new D1TelegramRecoveryHandoff(f.db,f.capabilities,f.now);assert.equal((await handoff.redeem("RF-ORDER-UNKNOWN-0001",unknown.browserSecret)).state,"pending");
    await f.db.prepare("DROP VIEW telegram_database_clock").run();await f.db.prepare(`CREATE VIEW telegram_database_clock AS SELECT ${Date.now()+600001} AS now_ms`).run();
    await assert.rejects(()=>handoff.redeem("RF-ORDER-UNKNOWN-0001",unknown.browserSecret),code("capability_expired"));assert.equal(await handoff.pruneExpired(),1);assert.equal(await handoff.pruneExpired(),0);
  } finally {await f.mf.dispose();}
});

test("native receipt abort-owned request scope retires provider-late SQL and never claims delivery",async()=>{
  const f=await fixture();try {
    let release!:()=>void;const gate=new Promise<void>(r=>{release=r;});let entered=false;let started!:()=>void;const start=new Promise<void>(r=>{started=r;});
    const sender:TelegramSender={destination:target.destination,async sendText(){entered=true;started();await gate;return {kind:"accepted",messageId:77};},async sendDocument(){throw new Error("not reached");}};
    const parent=new AbortController();let settled!:()=>void;const continuation=new Promise<void>(r=>{settled=r;});
    const pending=withinReceiptLifetime(parent.signal,(signal)=>withD1BusinessRequest(f.db,signal,async(db)=>{try {return await new D1TelegramReceiptWorkflow(db,f.capabilities,new D1OrderRepository(db,validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT),{now:f.now}),target,sender,f.now).submit(f.upload.capability,f.reference,key,bytes,signal);}finally{settled();}}));
    await Promise.race([start,pending]);assert.equal(entered,true);parent.abort();await assert.rejects(()=>pending,ReceiptOperationInterruptedError);release();await continuation;
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM telegram_delivery_parts WHERE state='accepted'").first<{n:number}>())!.n,0);
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM telegram_receipts WHERE state='accepted'").first<{n:number}>())!.n,0);
    assert.equal((await f.repo.getOrder(f.orderId)).paymentState,"proof_reserved");
  } finally {await f.mf.dispose();}
});


test("native handoff rechecks expiry after signing and never returns a newly stale credential",async()=>{
  const f=await fixture();try {
    const h=await f.workflow.createRecoveryHandoff(f.reference);f.advance(1000);
    await f.workflow.authorizeRecoveryHandoff(f.attemptId,h.supportCode,await f.recoveryInput(),context);
    const issue=f.capabilities.issue.bind(f.capabilities);
    f.capabilities.issue=async(input)=>{const result=await issue(input);await f.db.prepare("DROP VIEW telegram_database_clock").run();await f.db.prepare(`CREATE VIEW telegram_database_clock AS SELECT ${Date.now()+600001} AS now_ms`).run();return result;};
    await assert.rejects(()=>f.workflow.redeemRecoveryHandoff(f.reference,h.browserSecret),code("capability_invalid"));
  } finally {await f.mf.dispose();}
});

test("native receipt completed evidence survives independent disk reopening without byte storage or resend",async()=>{
  const path=await mkdtemp(join(tmpdir(),"rf-native-receipt-"));const f=await fixture({persist:path});
  let reopened:Awaited<ReturnType<typeof createD1Fixture>>|undefined;
  try {
    assert.equal((await f.complete()).state,"sent");const revision=(await f.repo.getOrder(f.orderId)).revision;const sent=f.sends();
    await f.mf.dispose();reopened=await createD1Fixture({persist:path,migrate:false});await upgradeNativeBusinessSchema(reopened.db,{profile:"telegram"});
    assert.equal((await reopened.db.prepare("SELECT count(*) AS n FROM orders").first<{n:number}>())!.n,1);
    const repo=new D1OrderRepository(reopened.db,validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT),{now:f.now});
    const workflow=new D1TelegramReceiptWorkflow(reopened.db,f.capabilities,repo,target,f.sender,f.now);
    assert.equal((await workflow.check(f.upload.capability,f.reference)).state,"sent");assert.equal(f.sends(),sent);assert.equal((await repo.getOrder(f.orderId)).revision,revision);
    const review=new D1InstaPayRepository(reopened.db,{now:f.now,telegramReceipts:true});assert.equal((await review.getReviewAttempt(f.attemptId)).canConfirm,true);
    assert.equal((await reopened.db.prepare("SELECT count(*) AS n FROM proof_objects").first<{n:number}>())!.n,0);
  } finally {if(reopened)await reopened.mf.dispose();else await f.mf.dispose();await rm(path,{recursive:true,force:true});}
});
