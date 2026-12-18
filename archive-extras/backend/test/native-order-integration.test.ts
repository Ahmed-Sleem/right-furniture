/** Native order + initial manual continuation + notifications in actual D1 batches. No provider requests. */
import assert from "node:assert/strict";
import test from "node:test";
import { createD1Fixture } from "./support/d1.js";
import { upgradeNativeBusinessSchema } from "../src/parallel/agent-a-d1/schema-upgrade.js";
import { D1OrderRepository } from "../src/parallel/agent-a-d1/orders.js";
import { D1InstaPayRepository } from "../src/parallel/agent-a-d1/instapay.js";
import { D1TelegramReceiptWorkflow } from "../src/parallel/agent-a-d1/telegram-receipt.js";
import { D1DomainError,D1ServiceUnavailableError } from "../src/parallel/agent-a-d1/errors.js";
import { L4InstapayReceiptService } from "../src/workflows/l4-instapay-receipt.js";
import { P6ProofCapabilityService } from "../src/workflows/p6-capability.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { parseP5OrderSubmission } from "../src/workflows/p5-validation.js";
import { TEST_P5_WORKFLOW_INPUT,p5OrderBody } from "./support/p5-fixtures.js";
import { withD1BusinessRequest } from "../src/adapters/d1-business-request.js";
const target={destination:"-1001234567890",dashboardOrigin:"https://staff.synthetic.test"};
const context={actorId:"synthetic-staff",requestId:"rf_native_order_staff_0001"};
async function fixture(method:"cod"|"instapay"="instapay") {
  const f=await createD1Fixture({migrate:false});try {
    await upgradeNativeBusinessSchema(f.db,{profile:"telegram"});let time=Date.now();const now=()=>time;
    const capabilities=new P6ProofCapabilityService(new Uint8Array(32).fill(31),{now,ttlSeconds:3600});
    const service=(version="synthetic-v1")=>new L4InstapayReceiptService({mode:"synthetic",instructions:{version,recipientLabel:"Synthetic Recipient",recipientAddress:"transfer@synthetic.test"}},capabilities);
    const config=validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT);
    const repository=(receipts=service())=>new D1OrderRepository(f.db,config,{now,receiptDelivery:"telegram",instapayReceipts:receipts,telegram:target});
    const repo=repository();const input=parseP5OrderSubmission(p5OrderBody("q".repeat(40),{payment_method:method}));const quote=repo.quote(input);
    const verified={catalogVersion:quote.catalogVersion,items:input.items,expiresAt:quote.expiresAt};const key="native-order-integration-".padEnd(40,"x"),request="rf_native_order_create_0001";
    const create=(r=repo)=>r.createOrder(input,verified,key,request);
    const review=new D1InstaPayRepository(f.db,{now,telegramReceipts:true,telegram:{target,orders:repo}});
    const counts=async()=>{const rows:Record<string,unknown>={};for(const table of ["customers","orders","payment_attempts","proof_objects","idempotency_keys","order_events","audit_events","telegram_destinations","telegram_delivery_events","telegram_delivery_parts"])rows[table]=(await f.db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()).results;return rows;};
    return {...f,repo,review,capabilities,now,advance:(ms:number)=>{time+=ms;},service,repository,create,input,verified,key,request,config,counts};
  }catch(e){await f.mf.dispose();throw e;}
}

test("native fresh InstaPay order atomically issues fixed initial instructions/capability and captures full notification without credentials",async()=>{
  const f=await fixture();try {
    assert.equal(f.repo.hasInstapayReceiptService(),true);const result=await f.create();assert.equal(result.replayed,false);assert.equal(result.instapay?.kind,"awaiting_proof");if(result.instapay?.kind!=="awaiting_proof")throw new Error("missing continuation");
    assert.equal(result.instapay.currency,"EGP");const row=(await f.db.prepare("SELECT * FROM payment_attempts").first())!;assert.equal(row.capability_version,1);assert.equal(row.capability_consumed_at,null);assert.equal(row.receipt_delivery_mode,"telegram");assert.equal(row.capability_expires_at,Date.parse(result.instapay.proofUpload.expiresAt));
    assert.deepEqual(JSON.parse(row.manual_instructions_snapshot as string),result.instapay.instructions);
    const verified=await f.capabilities.verify(result.instapay.proofUpload.capability,{orderReference:result.reference});assert.equal(verified.kind,"valid");if(verified.kind==="valid"){assert.equal(verified.claims.attemptId,row.id);assert.equal(verified.claims.capabilityVersion,1);}
    const events=await f.db.prepare("SELECT p.content,p.kind FROM telegram_delivery_parts p JOIN order_events e ON e.id=p.event_id WHERE e.event_type='order_requested' ORDER BY part").all<{content:string;kind:string}>();
    const text=events.results.map(r=>r.content).join("\n");assert.ok(events.results.length>=1);assert.ok(events.results.every(r=>r.kind==="text"));assert.match(text,/Synthetic/);assert.match(text,/Transfer code:/);assert.match(text,/Quantity:/);assert.match(text,/Address:/);assert.match(text,/Payment: "instapay"/);
    assert.equal(JSON.stringify(await f.counts()).includes(result.instapay.proofUpload.capability),false);assert.equal(text.includes(result.instapay.instructions.recipientAddress),false);
  }finally{await f.mf.dispose();}
});

test("native original order replay keeps snapshot/generation/expiry across config changes and never captures another event",async()=>{
  const f=await fixture();try {
    const first=await f.create();const before=await f.counts();f.advance(1000);const again=await f.create(f.repository(f.service("synthetic-v2")));
    assert.equal(again.replayed,true);assert.deepEqual(again.instapay,first.instapay);assert.equal(again.reference,first.reference);assert.deepEqual(await f.counts(),before);
    const privateRepo=new D1OrderRepository(f.db,f.config,{now:f.now});await assert.rejects(()=>f.create(privateRepo),(e:unknown)=>e instanceof D1DomainError&&e.code==="idempotency_conflict");assert.deepEqual(await f.counts(),before);
    f.advance(86400001);const expired=await f.create().catch((e:unknown)=>e);assert.ok(expired instanceof D1DomainError);assert.deepEqual(await f.counts(),before);
  }finally{await f.mf.dispose();}
});

test("native expired or consumed initial authority returns support on valid order replay and never resets recovery",async()=>{
  const f=await fixture();try {
    const first=await f.create();if(first.instapay?.kind!=="awaiting_proof")throw new Error("missing continuation");
    const attempt=(await f.db.prepare("SELECT id,order_id FROM payment_attempts").first<{id:string;order_id:string}>())!;
    const workflow=new D1TelegramReceiptWorkflow(f.db,f.capabilities,f.repo,target,{destination:target.destination,async sendText(){return {kind:"unknown"};},async sendDocument(){return {kind:"unknown"};}},f.now);
    await workflow.submit(first.instapay.proofUpload.capability,first.reference,"native-receipt".padEnd(40,"x"),new Uint8Array([0,1]));
    assert.deepEqual((await f.create()).instapay,{kind:"support_required"});const revision=(await f.repo.getOrder(attempt.order_id)).revision;
    await workflow.recoverForStaff(attempt.id,{expected_revision:revision,reason:"Customer phoned",customer_contact_confirmed:true,duplicate_delivery_acknowledged:true},context);
    const before=await f.counts();assert.deepEqual((await f.create()).instapay,{kind:"support_required"});assert.deepEqual(await f.counts(),before);
  }finally{await f.mf.dispose();}
});

test("native signer failure and notification/snapshot faults roll fresh business/idempotency writes back",async()=>{
  const f=await fixture();try {
    const original=f.capabilities.issue.bind(f.capabilities);f.capabilities.issue=async()=>{throw new Error("synthetic signer detail");};
    const before=await f.counts();await assert.rejects(()=>f.create(),D1ServiceUnavailableError);assert.deepEqual(await f.counts(),before);f.capabilities.issue=original;
    for(const table of ["payment_attempts","telegram_delivery_parts"]) {
      await f.db.prepare(`CREATE TRIGGER native_initial_fault BEFORE ${table==="payment_attempts"?"UPDATE":"INSERT"} ON ${table} BEGIN SELECT RAISE(ABORT,'synthetic'); END`).run();
      await assert.rejects(()=>f.create(),D1ServiceUnavailableError);assert.deepEqual(await f.counts(),before);await f.db.prepare("DROP TRIGGER native_initial_fault").run();
    }
    assert.equal((await f.create()).instapay?.kind,"awaiting_proof");
  }finally{await f.mf.dispose();}
});

test("native concurrent independent order creation returns one original continuation, order and notification",async()=>{
  const f=await fixture();try {
    const results=await Promise.allSettled([f.create(),f.create(f.repository())]);assert.equal(results.filter(r=>r.status==="fulfilled").length,2);
    const values=results.flatMap(r=>r.status==="fulfilled"?[r.value]:[]);assert.equal(values.filter(r=>!r.replayed).length,1);assert.deepEqual(values[0]!.instapay,values[1]!.instapay);
    for(const table of ["orders","payment_attempts","order_events","audit_events","telegram_delivery_events"])assert.equal((await f.db.prepare(`SELECT count(*) AS n FROM ${table}`).first<{n:number}>())!.n,1,table);
  }finally{await f.mf.dispose();}
});

test("native lifecycle and COD payment notifications are event-atomic and use post-transition historical snapshots",async()=>{
  const f=await fixture("cod");try {
    const created=await f.create();assert.equal(created.instapay,undefined);const order=(await f.db.prepare("SELECT id FROM orders").first<{id:string}>())!;
    await f.repo.contactOrder(order.id,0,"Customer called",context);await f.repo.confirmOrder(order.id,1,undefined,context);await f.repo.confirmCodCollection(order.id,2,undefined,context);await f.repo.completeOrder(order.id,3,undefined,context);
    const rows=await f.db.prepare("SELECT e.event_type,p.content FROM order_events e JOIN telegram_delivery_parts p ON p.event_id=e.id ORDER BY e.rowid,p.part").all<{event_type:string;content:string}>();
    for(const event of ["order_requested","order_contacted","order_confirmed","cod_collected","order_completed"])assert.ok(rows.results.some(r=>r.event_type===event));
    assert.match(rows.results.find(r=>r.event_type==="order_completed")!.content,/order: "completed"/);assert.match(rows.results.find(r=>r.event_type==="cod_collected")!.content,/Payment: "cod" \/ "paid"/);
    assert.equal((await f.db.prepare("SELECT capability_version FROM payment_attempts").first<{capability_version:number}>())!.capability_version,0);
  }finally{await f.mf.dispose();}
});

test("native lifecycle notification failure rolls back state/event/audit and stale retries cannot notify",async()=>{
  const f=await fixture("cod");try {
    await f.create();const order=(await f.db.prepare("SELECT id FROM orders").first<{id:string}>())!;const before=await f.counts();
    await f.db.prepare("CREATE TRIGGER notice_fault BEFORE INSERT ON telegram_delivery_parts BEGIN SELECT RAISE(ABORT,'synthetic'); END").run();
    await assert.rejects(()=>f.repo.contactOrder(order.id,0,undefined,context),D1ServiceUnavailableError);assert.deepEqual(await f.counts(),before);await f.db.prepare("DROP TRIGGER notice_fault").run();
    await f.repo.contactOrder(order.id,0,undefined,context);const after=await f.counts();await assert.rejects(()=>f.repo.contactOrder(order.id,0,undefined,context),(e:unknown)=>e instanceof D1DomainError&&e.code==="revision_conflict");assert.deepEqual(await f.counts(),after);
  }finally{await f.mf.dispose();}
});

test("native initial continuation composes with abort-owned SQL and rejects replay signing races without renewing",async()=>{
  const f=await fixture();try {
    const first=await f.create();let calls=0;const original=f.capabilities.issue.bind(f.capabilities);
    f.capabilities.issue=async(input)=>{const result=await original(input);if(++calls===2){f.advance(3600001);}return result;};
    const result=await withD1BusinessRequest(f.db,new AbortController().signal,(db)=>new D1OrderRepository(db,f.config,{now:f.now,receiptDelivery:"telegram",instapayReceipts:f.service(),telegram:target}).createOrder(f.input,f.verified,f.key,f.request));
    // Step1 prepares a potential fresh attempt; step2 signs the validated original snapshot, then crosses its deadline.
    assert.equal(first.reference,result.reference);assert.equal(result.replayed,true);assert.deepEqual(result.instapay,{kind:"support_required"});
    const abort=new AbortController();abort.abort();const before=await f.counts();await assert.rejects(()=>withD1BusinessRequest(f.db,abort.signal,async()=>f.create()));assert.deepEqual(await f.counts(),before);
  }finally{await f.mf.dispose();}
});


test("native manual review captures confirmed/rejected Telegram notices atomically without advancing order lifecycle",async()=>{
  for(const decision of ["paid","rejected"] as const) {
    const f=await fixture();try {
      const first=await f.create();if(first.instapay?.kind!=="awaiting_proof")throw new Error("missing continuation");
      const workflow=new D1TelegramReceiptWorkflow(f.db,f.capabilities,f.repo,target,{destination:target.destination,async sendText(){return {kind:"accepted",messageId:21};},async sendDocument(){return {kind:"accepted",messageId:22,fileId:"synthetic-document"};}},f.now);
      const submit=()=>workflow.submit(first.instapay!.kind==="awaiting_proof"?first.instapay!.proofUpload.capability:"",first.reference,"native-manual-receipt".padEnd(40,"x"),new Uint8Array([0,1]));
      let progress=await submit();for(let i=0;i<64&&progress.state!=="sent";i++){f.advance(3100);progress=await submit();}assert.equal(progress.state,"sent");
      const attempt=(await f.db.prepare("SELECT id FROM payment_attempts").first<{id:string}>())!;const review=await f.review.getReviewAttempt(attempt.id);const before=await f.counts();
      if(decision==="paid")for(const invalid of [undefined,{externalMatchConfirmed:false,transferCode:review.transferCode,amountPiastres:review.expectedAmountPiastres},{externalMatchConfirmed:true,transferCode:"RF-WRONG",amountPiastres:review.expectedAmountPiastres},{externalMatchConfirmed:true,transferCode:review.transferCode,amountPiastres:review.expectedAmountPiastres+1}]) {
        await assert.rejects(()=>f.review.confirmInstapay(attempt.id,review.revision,context,invalid as never),D1DomainError);assert.deepEqual(await f.counts(),before);
      }
      const action=()=>decision==="paid"?f.review.confirmInstapay(attempt.id,review.revision,context,{externalMatchConfirmed:true,transferCode:review.transferCode,amountPiastres:review.expectedAmountPiastres}):f.review.rejectInstapay(attempt.id,review.revision,"No matching funds",context);
      await f.db.prepare("CREATE TRIGGER native_review_fault BEFORE INSERT ON telegram_delivery_parts WHEN NEW.event_id IN (SELECT id FROM order_events WHERE event_type IN ('instapay_manually_confirmed','instapay_manually_rejected')) BEGIN SELECT RAISE(ABORT,'synthetic'); END").run();
      await assert.rejects(action,D1ServiceUnavailableError);assert.deepEqual(await f.counts(),before);await f.db.prepare("DROP TRIGGER native_review_fault").run();
      assert.equal((await action()).paymentState,decision);const order=(await f.db.prepare("SELECT id,status FROM orders").first<{id:string;status:string}>())!;assert.equal(order.status,"new");
      const texts=(await f.db.prepare("SELECT content FROM telegram_delivery_parts WHERE event_id IN (SELECT id FROM order_events WHERE event_type=?) ORDER BY part").bind(decision==="paid"?"instapay_manually_confirmed":"instapay_manually_rejected").all<{content:string}>()).results.map(r=>r.content).join("\n");assert.match(texts,new RegExp(`Payment: "instapay" / "${decision}"`));assert.ok(texts.includes(review.transferCode!));
    }finally{await f.mf.dispose();}
  }
});

test("native replay rechecks a concurrent receipt reservation after signing rather than returning stale initial authority",async()=>{
  const f=await fixture();try {
    const first=await f.create();if(first.instapay?.kind!=="awaiting_proof")throw new Error("missing continuation");
    const original=f.capabilities.issue.bind(f.capabilities);let calls=0;
    const workflow=new D1TelegramReceiptWorkflow(f.db,f.capabilities,f.repo,target,{destination:target.destination,async sendText(){return {kind:"unknown"};},async sendDocument(){return {kind:"unknown"};}},f.now);
    f.capabilities.issue=async(input)=>{const result=await original(input);if(++calls===2)await workflow.submit(first.instapay!.kind==="awaiting_proof"?first.instapay!.proofUpload.capability:"",first.reference,"native-race-receipt".padEnd(40,"x"),new Uint8Array([0,1]));return result;};
    const replay=await f.create();assert.equal(replay.replayed,true);assert.deepEqual(replay.instapay,{kind:"support_required"});assert.equal((await f.db.prepare("SELECT capability_version FROM payment_attempts").first<{capability_version:number}>())!.capability_version,2);
  }finally{await f.mf.dispose();}
});

test("native maximum cart initial issuance and notification fit one bounded batch; malformed and wrong manual match cannot mutate",async()=>{
  const f=await fixture();try {
    const products=Array.from({length:30},(_,i)=>({id:`product-${i}`,label:`Synthetic product ${i} ${"x".repeat(120)}`,variants:[{id:"standard",label:"Synthetic variant",unitPricePiastres:200000}]}));
    const config=validateP5WorkflowConfig({...TEST_P5_WORKFLOW_INPUT,catalog:{...TEST_P5_WORKFLOW_INPUT.catalog,products}});
    let batches=0,statements=0,maxBindings=0;
    const db={prepare(sql:string){const prepared=f.db.prepare(sql);return {bind(...args:unknown[]){maxBindings=Math.max(maxBindings,args.length);return prepared.bind(...args);},all:prepared.all.bind(prepared),run:prepared.run.bind(prepared)};},async batch(items:Parameters<typeof f.db.batch>[0]){batches++;statements=Math.max(statements,items.length);return f.db.batch<Record<string,unknown>>(items);}};
    const repo=new D1OrderRepository(db,config,{now:f.now,receiptDelivery:"telegram",instapayReceipts:f.service(),telegram:target});
    const input=parseP5OrderSubmission({...p5OrderBody("q".repeat(40),{payment_method:"instapay"}),items:products.map(p=>({product_id:p.id,variant_id:"standard",quantity:1}))});
    const quote=repo.quote(input),verified={catalogVersion:quote.catalogVersion,items:input.items,expiresAt:quote.expiresAt};
    const result=await repo.createOrder(input,verified,f.key,f.request);assert.equal(result.instapay?.kind,"awaiting_proof");assert.equal(batches,1);assert.ok(statements<=50,`batch statements ${statements}`);assert.ok(maxBindings<=100,`bound params ${maxBindings}`);
    const parts=(await f.db.prepare("SELECT content FROM telegram_delivery_parts ORDER BY part").all<{content:string}>()).results;assert.ok(parts.length>1);const text=parts.map(r=>r.content.slice(r.content.indexOf("\n")+1)).join("");for(const p of products)assert.ok(text.includes(p.label));assert.equal((await repo.getOrder((await f.db.prepare("SELECT id FROM orders").first<{id:string}>())!.id)).lines.length,30);
    const before=await f.counts(),attempt=(await f.db.prepare("SELECT id,manual_reference FROM payment_attempts").first<{id:string;manual_reference:string}>())!;
    for(const match of [undefined,{externalMatchConfirmed:false,transferCode:attempt.manual_reference,amountPiastres:quote.totalPiastres},{externalMatchConfirmed:true,transferCode:"RF-WRONG",amountPiastres:quote.totalPiastres},{externalMatchConfirmed:true,transferCode:attempt.manual_reference,amountPiastres:quote.totalPiastres+1}]) {
      await assert.rejects(()=>f.review.confirmInstapay(attempt.id,0,context,match as never),D1DomainError);assert.deepEqual(await f.counts(),before);
    }
    for(const bad of [{...input,paymentMethod:"card"},{...input,contact:{...input.contact,primaryMobile:"bad"}},{...input,items:[]}])await assert.rejects(()=>repo.createOrder(bad as never,verified,f.key,f.request),D1DomainError);
    assert.deepEqual(await f.counts(),before);
  }finally{await f.mf.dispose();}
});


test("native late initial signer cannot enter SQL after request retirement",async()=>{
  const f=await fixture();try {
    let entered!:()=>void,release!:()=>void,finished!:()=>void;
    const ready=new Promise<void>(r=>{entered=r;}),hold=new Promise<void>(r=>{release=r;}),done=new Promise<void>(r=>{finished=r;});
    const original=f.capabilities.issue.bind(f.capabilities);f.capabilities.issue=async input=>{entered();await hold;return original(input);};
    const before=await f.counts(),abort=new AbortController();
    const pending=withD1BusinessRequest(f.db,abort.signal,async db=>{try{return await new D1OrderRepository(db,f.config,{now:f.now,receiptDelivery:"telegram",instapayReceipts:f.service(),telegram:target}).createOrder(f.input,f.verified,f.key,f.request);}finally{finished();}});
    await ready;abort.abort();await assert.rejects(()=>pending,D1ServiceUnavailableError);release();await done;assert.deepEqual(await f.counts(),before);
  }finally{await f.mf.dispose();}
});

test("native legacy private proof finalization captures one awaiting-review notification atomically",async()=>{
  const f=await fixture();try {
    const orders=new D1OrderRepository(f.db,f.config,{now:f.now,telegram:target});
    const first=await f.create(orders),repo=new D1InstaPayRepository(f.db,{now:f.now,telegram:{target,orders}});
    const attempt=(await f.db.prepare("SELECT id FROM payment_attempts").first<{id:string}>())!;
    const metadata={mediaType:"image/png" as const,byteSize:58,width:2,height:2,checksumSha256:"a".repeat(64)};
    const claims=await repo.prepareCapability(attempt.id,first.reference,new Date(f.now()+3600000).toISOString());
    const reservation=await repo.reserveProof(claims,metadata),before=await f.counts();
    await f.db.prepare("CREATE TRIGGER private_notice_fault BEFORE INSERT ON telegram_delivery_parts BEGIN SELECT RAISE(ABORT,'synthetic'); END").run();
    await assert.rejects(()=>repo.finalizeProof(reservation.proofId,metadata),D1ServiceUnavailableError);assert.deepEqual(await f.counts(),before);await f.db.prepare("DROP TRIGGER private_notice_fault").run();
    await repo.finalizeProof(reservation.proofId,metadata);const after=await f.counts();await repo.finalizeProof(reservation.proofId,metadata);assert.deepEqual(await f.counts(),after);
    const rows=(await f.db.prepare("SELECT p.content FROM telegram_delivery_parts p JOIN order_events e ON e.id=p.event_id WHERE e.event_type='instapay_proof_awaiting_manual_check'").all<{content:string}>()).results;
    assert.equal(rows.length,1);assert.match(rows[0]!.content,/Payment: "instapay" \/ "awaiting_manual_check"/);assert.equal((await repo.getReviewAttempt(attempt.id)).canConfirm,true);
    const second=await orders.createOrder(f.input,f.verified,"native-private-abandon".padEnd(40,"x"),f.request);
    const next=(await f.db.prepare("SELECT a.id FROM payment_attempts a JOIN orders o ON o.id=a.order_id WHERE o.public_reference=?").bind(second.reference).first<{id:string}>())!;
    const nextClaims=await repo.prepareCapability(next.id,second.reference,new Date(f.now()+3600000).toISOString()),pending=await repo.reserveProof(nextClaims,metadata);
    const count=(await f.db.prepare("SELECT count(*) AS n FROM telegram_delivery_events").first<{n:number}>())!.n;
    const abandoner=new D1InstaPayRepository(f.db,{now:f.now,telegram:{target,orders:{async getOrder(){throw new Error("Abandonment must not build an awaiting-review notice");}}}});
    await assert.doesNotReject(()=>abandoner.abandonProof(pending.proofId));
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM telegram_delivery_events").first<{n:number}>())!.n,count);
    assert.equal((await f.db.prepare("SELECT state FROM proof_objects WHERE id=?").bind(pending.proofId).first<{state:string}>())!.state,"abandoned");
  }finally{await f.mf.dispose();}
});
