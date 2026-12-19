import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { nativeStaffFixture } from "./support/native-staff-application.js";
import { createNativeStaffApplication } from "../src/adapters/native-staff-application.js";
import { staffD1Binding } from "../src/adapters/d1-staff-binding.js";
import { adminRequest, TEST_CSRF_TOKEN, TEST_ADMIN_HOST, ALLOWED_A, TEST_GITHUB_CLIENT_SECRET, TEST_GITHUB_TOKEN } from "./parallel-agent-b/support.js";
import { ADMIN_CSRF_HEADER } from "../src/security/admin-contract.js";
import { STAFF_AUTH_LOGOUT_PATH } from "../src/parallel/agent-b-auth/protocol.js";
const base="/api/v1/admin", attempts=`${base}/instapay/attempts`;

test("native staff real combined schema OAuth bootstrap code assets and native records share session authority",async()=>{
  const f=await nativeStaffFixture();try {
    const boot=await f.handler(f.request(`${base}/bootstrap`));assert.equal(boot.status,200);
    const actor=(await boot.json()).data.actor;assert.equal(actor.id,`github:${ALLOWED_A}`);assert.equal(actor.capability,"staff");
    for(const path of ["/staff/",f.input.workspace.script.path,f.input.workspace.style.path,`${base}/orders`,`${base}/customers`,`${base}/orders/${f.instapay.order_id}`,`${attempts}/${f.instapay.id}`,`${attempts}/${f.instapay.id}/receipt-recovery`]){
      const response=await f.handler(f.request(path));assert.equal(response.status,200,path);assert.equal(response.headers.get("Cache-Control"),"no-store");assert.equal(response.headers.get("X-Content-Type-Options"),"nosniff");
      const text=await response.text();for(const secret of [TEST_GITHUB_CLIENT_SECRET,TEST_GITHUB_TOKEN,f.logged.token!,"synthetic-private-file","proof_path","file_id"])assert.equal(text.includes(secret),false,`${path} leaks ${secret}`);
    }
    const list=await (await f.handler(f.request(`${base}/orders`))).json();assert.equal(list.data.orders.length,2);
    assert.equal((await f.db.prepare("SELECT count(*) n FROM native_schema_history").first<{n:number}>())!.n,15);
    assert.equal((await f.db.prepare("SELECT count(*) n FROM staff_schema_history").first<{n:number}>())!.n,2);
    assert.equal(f.github.tokenCalls.length,1);assert.equal(f.github.userCalls.length,1);assert.equal(f.sends(),0);
    assert.equal((await f.db.prepare("PRAGMA foreign_key_check").all()).results.length,0);
  }finally{await f.mf.dispose();}
});

test("native staff CSRF revision race lifecycle and independent COD authority use existing domain rules",async()=>{
  const f=await nativeStaffFixture();try {
    const path=`${base}/orders/${f.cod.order_id}/contact`,body={expected_revision:0};
    assert.equal((await f.handler(f.request(path,body,{[ADMIN_CSRF_HEADER]:"x".repeat(32)}))).status,403);
    assert.equal((await f.handler(f.request(path,body,{Origin:"https://evil.test"}))).status,403);
    const race=await Promise.all([f.handler(f.request(path,body)),f.handler(f.request(path,body))]);assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
    const row=await f.orders.getOrder(f.cod.order_id);assert.equal(row.status,"contacted");assert.equal(row.paymentState,"pay_on_delivery");assert.equal(row.revision,1);
    const events=(await f.db.prepare("SELECT actor_id FROM order_events WHERE order_id=? AND actor_id IS NOT NULL").bind(f.cod.order_id).all()).results;assert.ok(events.some(row=>row.actor_id===`github:${ALLOWED_A}`));
    const forbidden=await f.handler(f.request(`${base}/orders/${f.instapay.order_id}/cod/confirm-collected`,{expected_revision:0,confirmed_collected:true}));assert.ok([400,422].includes(forbidden.status));
    assert.equal((await f.orders.getOrder(f.instapay.order_id)).paymentState,"awaiting_proof");
    assert.equal((await f.handler(f.request(`${base}/orders/00000000-0000-7000-8000-000000000001`))).status,404);
  }finally{await f.mf.dispose();}
});

test("native staff admission denial and safe missing receipts never send files or authorize payment",async()=>{
  const f=await nativeStaffFixture();try {
    const path=`${attempts}/${f.instapay.id}/receipt-recovery`;f.setAdmission(false);
    assert.equal((await f.handler(f.request(path))).status,429);assert.equal(f.admissionCalls(),1);
    f.setAdmission(true);const response=await f.handler(f.request(path));assert.equal(response.status,200);
    const row=(await response.json()).data;assert.equal(row.can_authorize,true);assert.equal(row.receipt_recorded,false);assert.equal(row.payment_state,"awaiting_proof");
    assert.equal((await f.handler(f.request(`${attempts}/${f.instapay.id}/proof`))).status,404);
    assert.equal((await f.handler(f.request(`${attempts}/${f.instapay.id}/reconcile-receipt`,{expected_revision:0}))).status,422);
    assert.equal((await f.orders.getOrder(f.instapay.order_id)).paymentState,"awaiting_proof");assert.equal(f.sends(),0);
    const unknown=await f.handler(f.request(`${base}/not-a-route`));assert.equal(unknown.status,404);
  }finally{await f.mf.dispose();}
});

test("native staff established browser handoff approval is atomic and restores submission not funds",async()=>{
  const f=await nativeStaffFixture();try {
    const handoff=await f.receipts.createRecoveryHandoff(f.instapay.initial.reference);
    const path=`${attempts}/${f.instapay.id}/authorize-recovery-handoff`;
    const body={support_code:handoff.supportCode,expected_revision:0,reason:"Established phone independently checked",customer_contact_confirmed:true,duplicate_delivery_acknowledged:true};
    const result=await f.handler(f.request(path,body));assert.equal(result.status,200,await result.clone().text());
    assert.deepEqual((await result.json()).data,{payment_state:"awaiting_proof",revision:1});
    assert.equal((await f.handler(f.request(path,body))).status,409);
    const ready=await f.receipts.redeemRecoveryHandoff(f.instapay.initial.reference,handoff.browserSecret);assert.equal(ready.state,"ready");
    const history=await(await f.handler(f.request(`${attempts}/${f.instapay.id}/receipt-recovery`))).json();assert.equal(history.data.revision,1);assert.ok(history.data.history.length>0);
    assert.equal((await f.orders.getOrder(f.instapay.order_id)).paymentState,"awaiting_proof");assert.equal(f.sends(),0);
  }finally{await f.mf.dispose();}
});

test("native staff no Access/header fallback wrong host revoked replay and abort block all route families",async()=>{
  const f=await nativeStaffFixture();try {
    const paths=["/staff/",f.input.workspace.script.path,`${base}/orders`,`${attempts}/${f.instapay.id}`,`${attempts}/${f.instapay.id}/receipt-recovery`,`${base}/bootstrap`];
    for(const path of paths){
      assert.equal((await f.handler(adminRequest(path,{headers:{"Cf-Access-Jwt-Assertion":"synthetic-forged-access","X-Staff-Actor":"github:1234567"}}))).status,401,path);
      assert.equal((await f.handler(f.request(path,undefined,{Host:"evil.test"}))).status,404,path);
    }
    const controller=new AbortController();controller.abort();assert.equal((await f.handler(new Request(f.request(`${base}/orders`),{signal:controller.signal}))).status,503);
    assert.equal((await f.handler(f.request(STAFF_AUTH_LOGOUT_PATH,{}))).status,200);
    for(const path of paths)assert.equal((await f.handler(f.request(path))).status,401,path);
    assert.equal((await f.orders.getOrder(f.cod.order_id)).revision,0);assert.equal(f.sends(),0);
  }finally{await f.mf.dispose();}
});

test("native staff startup rejects incomplete mixed authority and snapshots config/assets/admission",async()=>{
  const f=await nativeStaffFixture();try {
    for(const override of [{admission:{}},{sender:{}},{capabilities:{}},{database:{}},{telegram:{...f.target,dashboardOrigin:"https://wrong.test"}},{orders:{...f.input.orders,expectedPublicHost:TEST_ADMIN_HOST}}])assert.throws(()=>createNativeStaffApplication({...f.input,...override} as never,f.options));
    for(const options of [{...f.options,assertionVerifier:{}},{...f.options,identityPort:{}},{...f.options,registerRoutes:()=>{}}])assert.throws(()=>createNativeStaffApplication(f.input,options as never));
    const input={...f.input,auth:structuredClone(f.input.auth),workspace:structuredClone(f.input.workspace),admission:{...f.input.admission}};
    const handler=createNativeStaffApplication(input,f.options);Reflect.set(input.auth.approvedGithubAccountIds,"length",0);Reflect.set(input.workspace.script,"body","mutated");input.admission.consume=async()=>false;
    assert.equal((await handler(f.request(`${base}/orders`))).status,200);
    assert.notEqual(await(await handler(f.request(input.workspace.script.path))).text(),"mutated");
    assert.equal((await handler(f.request(`${attempts}/${f.instapay.id}/receipt-recovery`))).status,200);
  }finally{await f.mf.dispose();}
});

test("native staff structural binding rejects null failed foreign statements without SQL rewriting",async()=>{
  const malformed={prepare(){return {bind(){return this;},async all(){return {success:true,results:null};},async run(){return {success:false,results:[]};}};},async batch(){return [];}};
  const bridge=staffD1Binding(malformed);await assert.rejects(()=>bridge.prepare("SELECT 1").all());await assert.rejects(()=>bridge.prepare("SELECT 1").run());
  await assert.rejects(()=>bridge.batch([staffD1Binding(malformed).prepare("SELECT 1")]));await assert.rejects(()=>bridge.batch([bridge.prepare("SELECT 1")]));
});

test("native staff remains hidden and never imports runtime schema application or public/private fallback",async()=>{
  const source=await readFile(new URL("../src/adapters/native-staff-application.ts",import.meta.url),"utf8");assert.doesNotMatch(source,/upgradeNative|schema-upgrade|persistence\/|worker-application|createProtectedAdminRequestHandler/u);
  for(const file of ["../src/adapters/worker.ts","../src/composition.ts","../src/adapters/worker-package.ts"]){const value=await readFile(new URL(file,import.meta.url),"utf8");assert.doesNotMatch(value,/native-staff-application|native-entry/u);}
  assert.equal(TEST_CSRF_TOKEN.length,32);
});

test("native staff stalled mutation bodies cancel at parent abort and cannot start a later native mutation",async()=>{
  const f=await nativeStaffFixture();try {
    const abort=new AbortController();let cancel=0,opened!:()=>void;
    const opening=new Promise<void>(resolve=>{opened=resolve;});
    const body=new ReadableStream<Uint8Array>({pull(){opened();},cancel(){cancel++;}},{highWaterMark:0});
    const template=f.request(`${base}/orders/${f.cod.order_id}/contact`,{});
    const request=new Request(template,{body,signal:abort.signal,duplex:"half"} as RequestInit);
    const pending=f.handler(request);await opening;abort.abort();
    assert.equal((await pending).status,503);await new Promise(resolve=>setTimeout(resolve,20));assert.equal(cancel,1);
    assert.equal((await f.orders.getOrder(f.cod.order_id)).revision,0);
  }finally{await f.mf.dispose();}
});

test("native staff COD collected action changes payment only after explicit collection acknowledgment",async()=>{
  const f=await nativeStaffFixture();try {
    const path=`${base}/orders/${f.cod.order_id}/cod/confirm-collected`;
    assert.equal((await f.handler(f.request(path,{expected_revision:0}))).status,400);
    assert.equal((await f.handler(f.request(`${base}/orders/${f.cod.order_id}/contact`,{expected_revision:0}))).status,200);
    assert.equal((await f.handler(f.request(`${base}/orders/${f.cod.order_id}/confirm`,{expected_revision:1}))).status,200);
    const result=await f.handler(f.request(path,{expected_revision:2,collection_confirmed:true}));assert.equal(result.status,200);
    const row=await f.orders.getOrder(f.cod.order_id);assert.equal(row.paymentState,"paid");assert.equal(row.status,"confirmed");assert.equal(row.revision,3);
    assert.equal((await f.handler(f.request(path,{expected_revision:0,collection_confirmed:true}))).status,409);
    const foreign=await f.handler(f.request(`${base}/orders/${f.instapay.order_id}/cod/confirm-collected`,{expected_revision:0,collection_confirmed:true}));assert.equal(foreign.status,422);
    assert.equal((await f.orders.getOrder(f.instapay.order_id)).paymentState,"awaiting_proof");
  }finally{await f.mf.dispose();}
});

test("native staff native DB failures map to safe service errors and logs never contain SQL secrets or cookies",async()=>{
  const f=await nativeStaffFixture();try {
    const logs:unknown[]=[],marker="synthetic-sensitive-sql-detail";
    const database={prepare(sql:string){if(/FROM orders|FROM payment_attempts/iu.test(sql))throw new Error(marker);return f.db.prepare(sql);},batch:f.db.batch.bind(f.db)};
    const handler=createNativeStaffApplication({...f.input,database},{...f.options,onSafeRequestLog:row=>logs.push(row)});
    assert.equal((await handler(f.request(`${base}/bootstrap`))).status,200);
    for(const path of [`${base}/orders`,`${attempts}/${f.instapay.id}`,`${attempts}/${f.instapay.id}/receipt-recovery`]){
      const response=await handler(f.request(path));assert.equal(response.status,503,path);assert.equal(response.headers.get("Cache-Control"),"no-store");
      const value=await response.json();assert.equal(value.error.code,"service_unavailable");assert.equal(JSON.stringify(value).includes(marker),false);
    }
    const text=JSON.stringify(logs);for(const secret of [marker,f.logged.token!,TEST_GITHUB_TOKEN,TEST_GITHUB_CLIENT_SECRET,"customer_snapshot","Content-Type"])assert.equal(text.includes(secret),false);
    assert.ok(logs.length>=3);assert.equal((await f.orders.getOrder(f.cod.order_id)).revision,0);
  }finally{await f.mf.dispose();}
});

test("native staff receipt forwarding is not funds and exact external manual match is required through native authenticated HTTP",async()=>{
  const f=await nativeStaffFixture();try {
    await f.forward();const before=await f.orders.getOrder(f.instapay.order_id);assert.equal(before.paymentState,"awaiting_manual_check");
    const detail=await(await f.handler(f.request(`${attempts}/${f.instapay.id}`))).json();assert.equal(detail.data.can_confirm,true);assert.equal(detail.data.receipt_evidence,"telegram_forwarded");
    const path=`${attempts}/${f.instapay.id}/confirm`,body={expected_revision:before.revision,external_match_confirmed:true,transfer_code:detail.data.transfer_code,amount_piastres:detail.data.expected_amount_piastres};
    assert.equal((await f.handler(f.request(path,{expected_revision:before.revision}))).status,400);
    assert.equal((await f.handler(f.request(path,{...body,transfer_code:"RF-WRONG-1234"}))).status,422);
    assert.equal((await f.handler(f.request(path,{...body,amount_piastres:body.amount_piastres+1}))).status,422);
    assert.equal((await f.orders.getOrder(f.instapay.order_id)).paymentState,"awaiting_manual_check");
    const response=await f.handler(f.request(path,body));assert.equal(response.status,200);const after=await f.orders.getOrder(f.instapay.order_id);
    assert.equal(after.paymentState,"paid");assert.equal(after.status,"new");assert.equal(after.revision,before.revision+1);
    assert.equal((await f.handler(f.request(path,body))).status,422);
  }finally{await f.mf.dispose();}
});

test("native staff pagination analytics and bad cursors preserve existing HTTP error vocabulary",async()=>{
  const f=await nativeStaffFixture();try {
    const first=await(await f.handler(f.request(`${base}/orders?limit=1`))).json();assert.equal(first.data.orders.length,1);assert.ok(first.data.next_cursor);
    const next=await(await f.handler(f.request(`${base}/orders?limit=1&cursor=${encodeURIComponent(first.data.next_cursor)}`))).json();assert.equal(next.data.orders.length,1);assert.notEqual(next.data.orders[0].id,first.data.orders[0].id);assert.equal(next.data.next_cursor,undefined);
    for(const path of [`${base}/orders?cursor=not-a-cursor`,`${base}/customers?cursor=not-a-cursor`,`${base}/orders?limit=999`]){
      const response=await f.handler(f.request(path));assert.equal(response.status,400,path);assert.equal((await response.json()).error.code,"bad_request");
    }
    const day=new Date().toISOString().slice(0,10),analytics=await f.handler(f.request(`${base}/analytics/orders?from=${day}&to=${day}`));assert.equal(analytics.status,200);assert.ok((await analytics.json()).data.order_aggregates);
  }finally{await f.mf.dispose();}
});
