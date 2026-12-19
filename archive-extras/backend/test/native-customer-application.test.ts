import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { nativeCustomerFixture } from "./support/native-customer-application.js";
import { createNativeCustomerApplication } from "../src/adapters/native-customer-application.js";
import { createP5PublicRequestHandler, createTelegramP5PublicRequestHandler } from "../src/workflows/p5-public.js";
import { p5OrderBody, p5QuoteBody } from "./support/p5-fixtures.js";
const base="/api/v1/public", quotePath=`${base}/checkout/quote`;
function headers(response:Response){assert.equal(response.headers.get("Cache-Control"),"no-store");assert.equal(response.headers.get("Referrer-Policy"),"no-referrer");assert.equal(response.headers.get("X-Content-Type-Options"),"nosniff");}

test("native guest signed quote and COD/Telegram orders reuse shared HTTP projection and same staff database",async()=>{
  const f=await nativeCustomerFixture();try{
    const q=await f.quote();assert.equal(q.total_piastres,3590000);assert.equal(q.tax_included,true);assert.match(q.quote_token,/^[A-Za-z0-9_-]{40,2048}$/u);
    const req=f.orderRequest(q.quote_token,"cod");const response=await f.customer(req);assert.equal(response.status,201);headers(response);
    const cod=(await response.json()).data;assert.equal(cod.payment_state,"pay_on_delivery");assert.equal(cod.instapay,undefined);
    const receipt=await f.order("instapay","native-second-order-key".padEnd(40,"x"));assert.equal(receipt.payment_state,"awaiting_proof");assert.ok(receipt.instapay,"Telegram continuation must be projected");assert.equal(receipt.instapay.kind,"awaiting_proof");
    assert.deepEqual(Object.keys(receipt).sort(),["instapay","payment_state","reference","status"]);
    assert.deepEqual(Object.keys(receipt.instapay).sort(),["currency","expected_total_piastres","instructions","kind","proof_upload","transfer_code"]);
    assert.ok(receipt.instapay.proof_upload.capability);assert.equal(f.sends(),0);
    const list=await(await f.handler(f.request("/api/v1/admin/orders"))).json();assert.equal(list.data.orders.length,4);assert.ok(list.data.orders.some((row:{reference:string})=>row.reference===receipt.reference));
    const stored=await f.db.prepare("SELECT contact_snapshot,payment_state FROM orders WHERE public_reference=?").bind(receipt.reference).first();assert.equal(stored!.payment_state,"awaiting_proof");
    assert.equal((await f.db.prepare("SELECT count(*) n FROM native_schema_history").first<{n:number}>())!.n,15);
    assert.equal((await f.db.prepare("SELECT count(*) n FROM staff_schema_history").first<{n:number}>())!.n,2);
    assert.equal((await f.db.prepare("PRAGMA foreign_key_check").all()).results.length,0);
    assert.equal(f.ingress.includes(req),true);
  }finally{await f.mf.dispose();}
});

test("native guest lost-response concurrent original replay is one order, same continuation; changed fingerprint conflicts",async()=>{
  const f=await nativeCustomerFixture();try{
    const q=await f.quote();const responses=await Promise.all([f.customer(f.orderRequest(q.quote_token)),f.customer(f.orderRequest(q.quote_token))]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,201]);
    const [a,b]=await Promise.all(responses.map(r=>r.json()));assert.deepEqual(a.data,b.data);assert.ok(a.data.instapay.proof_upload.capability);
    const replay=await f.customer(f.orderRequest(q.quote_token));assert.equal(replay.status,200);assert.deepEqual((await replay.json()).data,a.data);
    const changed=await f.customer(f.publicRequest(`${base}/orders`,p5OrderBody(q.quote_token,{name:"Changed Customer",payment_method:"instapay"}),{"Idempotency-Key":"native-customer-order-key".padEnd(40,"x")}));assert.equal(changed.status,409);assert.equal((await changed.json()).error.code,"conflict");
    assert.equal((await f.db.prepare("SELECT count(*) n FROM orders").first<{n:number}>())!.n,3);assert.equal(f.sends(),0);
  }finally{await f.mf.dispose();}
});

test("native guest handoff requires staff independent acknowledgements and private browser secret; rotation grants receipt not funds",async()=>{
  const f=await nativeCustomerFixture();try{
    const initial=await f.order();const path=`${base}/orders/${initial.reference}/instapay-recovery-handoff`;
    const created=await f.customer(f.publicRequest(path,{turnstile_token:"synthetic-turnstile-token"}));assert.equal(created.status,201);headers(created);const handoff=(await created.json()).data;
    assert.deepEqual(Object.keys(handoff).sort(),["browser_secret","expires_at","poll_after_seconds","support_code"]);
    const row=(await f.db.prepare("SELECT a.id,a.order_id,o.revision FROM payment_attempts a JOIN orders o ON o.id=a.order_id WHERE o.public_reference=?").bind(initial.reference).first<{id:string;order_id:string;revision:number}>())!;
    const staffPath=`/api/v1/admin/instapay/attempts/${row.id}/authorize-recovery-handoff`;
    const body={support_code:handoff.support_code,expected_revision:row.revision,reason:"Independently contacted established phone",customer_contact_confirmed:true,duplicate_delivery_acknowledged:true};
    assert.equal((await f.handler(f.request(staffPath,{...body,customer_contact_confirmed:false}))).status,400);
    assert.equal((await f.customer(f.publicRequest(`${path}/redeem`,{turnstile_token:"synthetic-turnstile-token",browser_secret:"a".repeat(64)}))).status,422);
    assert.equal((await f.handler(f.request(staffPath,body))).status,200);
    const ready=await f.customer(f.publicRequest(`${path}/redeem`,{turnstile_token:"synthetic-turnstile-token",browser_secret:handoff.browser_secret}));assert.equal(ready.status,200);const continuation=(await ready.json()).data;assert.equal(continuation.state,"ready");assert.notEqual(continuation.proof_upload.capability,initial.instapay.proof_upload.capability);
    assert.equal((await f.customer(f.receiptRequest(initial.reference,initial.instapay.proof_upload.capability,true))).status,422);
    const status=await f.customer(f.receiptRequest(initial.reference,continuation.proof_upload.capability,true));assert.equal(status.status,202);headers(status);assert.equal((await status.json()).data.delivery.state,"pending");
    assert.equal((await f.orders.getOrder(row.order_id)).paymentState,"awaiting_proof");assert.equal(f.sends(),0);
  }finally{await f.mf.dispose();}
});

test("native guest opaque receipt provider uncertainty stays unpaid and status never retransmits or leaks file IDs",async()=>{
  const f=await nativeCustomerFixture();try{
    const initial=await f.order();let documents=0;
    const customer=createNativeCustomerApplication({...f.customerInput,sender:{destination:f.target.destination,async sendText(){return {kind:"accepted",messageId:1};},async sendDocument(){documents++;return {kind:"unknown"};}}});
    const sent=await customer(f.receiptRequest(initial.reference,initial.instapay.proof_upload.capability));assert.equal(sent.status,202);headers(sent);const value=await sent.json();assert.equal(value.data.delivery.state,"uncertain");assert.equal(documents,1);
    for(let i=0;i<2;i++){const status=await customer(f.receiptRequest(initial.reference,initial.instapay.proof_upload.capability,true));assert.equal(status.status,202);assert.equal((await status.json()).data.delivery.state,"uncertain");}
    assert.equal(documents,1);assert.doesNotMatch(JSON.stringify(value),/file_id|fileId|messageId|customer_snapshot|paid/u);
    const state=await f.db.prepare("SELECT payment_state FROM orders WHERE public_reference=?").bind(initial.reference).first();assert.equal(state!.payment_state,"proof_reserved");
  }finally{await f.mf.dispose();}
});

test("native customer ingress rejects host origin metadata unknown/staff/legacy-file paths before admission",async()=>{
  const f=await nativeCustomerFixture();try{
    for(const [path,custom,status] of [[quotePath,{Host:"evil.test"},404],[quotePath,{Origin:"https://evil.test"},404],[quotePath,{"Sec-Fetch-Site":"cross-site"},400],[quotePath,{"Content-Encoding":"gzip"},400],[`${quotePath}?token=do-not-log`,{},400],["/staff/",{},404],["/api/v1/admin/orders",{},404],[`${base}/orders/RF-ORDER-SYNTHETIC/instapay-proof`,{},404],["/",{},404]] as const){const result=await f.customer(f.publicRequest(path,p5QuoteBody(),custom));assert.equal(result.status,status,path);headers(result);}
    const get=new Request(f.publicRequest(quotePath).url,{headers:f.publicRequest(quotePath).headers});assert.equal((await f.customer(get)).status,404);assert.deepEqual(f.calls,[]);assert.equal(f.sends(),0);
  }finally{await f.mf.dispose();}
});

test("native customer all routes require aggregate and original-ingress client admission before body SQL or verification",async()=>{
  const f=await nativeCustomerFixture();try{
    const paths=[quotePath,`${base}/orders`,`${base}/orders/RF-ORDER-SYNTHETIC/instapay-receipt`,`${base}/orders/RF-ORDER-SYNTHETIC/instapay-receipt/status`,`${base}/orders/RF-ORDER-SYNTHETIC/instapay-recovery-handoff`,`${base}/orders/RF-ORDER-SYNTHETIC/instapay-recovery-handoff/redeem`];
    for(const path of paths)for(const stage of ["global","client"] as const)for(const kind of ["deny","throw","malformed"] as const){
      let reads=0,cancels=0,sql=0,verifications=0;const seen:Request[]=[];
      const admission={async global(){return true;},async client({request}:{request:Request}){seen.push(request);return true;},[stage]:async(value:{request?:Request})=>{if(value.request)seen.push(value.request);if(kind==="throw")throw new Error("synthetic-private-limiter");return kind==="deny"?false:undefined as unknown as boolean;}};
      const input={...f.customerInput,admission,database:{prepare(){sql++;throw new Error("Unexpected SQL");},batch:async()=>{sql++;throw new Error("Unexpected SQL");}},turnstileVerifier:{async verify(){verifications++;throw new Error("Unexpected verifier");}}};
      const basic=f.publicRequest(path);const req=new Request(basic.url,{method:"POST",headers:{...Object.fromEntries(basic.headers),...(path.includes("instapay-receipt")?{"Content-Type":"multipart/form-data; boundary=synthetic-boundary","Idempotency-Key":"native-denied-receipt".padEnd(40,"x")}: {})},body:new ReadableStream({pull(){reads++;},cancel(){cancels++;}},{highWaterMark:0}),duplex:"half"} as RequestInit);
      const response=await createNativeCustomerApplication(input)(req);assert.equal(response.status,kind==="deny"?429:503,`${path} ${stage} ${kind}`);headers(response);assert.equal(reads,0);assert.equal(cancels,1);assert.equal(sql,0);assert.equal(verifications,0);if(stage==="client")assert.equal(seen[0],req);assert.doesNotMatch(await response.text(),/private-limiter/u);
    }
  }finally{await f.mf.dispose();}
});

test("native customer bad verification stale quote invalid catalog disabled method and missing capability are safe definite errors",async()=>{
  const f=await nativeCustomerFixture();try{
    const q=await f.quote();f.setVerified(false);assert.equal((await f.customer(f.orderRequest(q.quote_token))).status,422);f.setVerified(true);
    const stale=await f.customer(f.orderRequest("s".repeat(40)));assert.equal(stale.status,409);assert.equal((await stale.json()).error.code,"quote_stale");
    const invalid=await f.customer(f.publicRequest(quotePath,p5QuoteBody({items:[{product_id:"unknown",variant_id:"standard",quantity:1}]})));assert.equal(invalid.status,422);
    const card=await f.customer(f.orderRequest(q.quote_token,"card"));assert.equal(card.status,422);assert.equal((await card.json()).error.code,"payment_method_unavailable");
    const missing=await f.customer(f.receiptRequest("RF-ORDER-SYNTHETIC","invalid-capability",true));assert.equal(missing.status,422);
    assert.equal((await f.db.prepare("SELECT count(*) n FROM orders").first<{n:number}>())!.n,2);assert.equal(f.sends(),0);
  }finally{await f.mf.dispose();}
});

test("native customer parent abort fences late verifier before any order commit and retires original body",async()=>{
  const f=await nativeCustomerFixture();try{
    const q=await f.quote();let release!:()=>void,entered!:()=>void;const start=new Promise<void>(r=>{entered=r;});let held:AbortSignal|undefined;
    const customer=createNativeCustomerApplication({...f.customerInput,turnstileVerifier:{async verify(value){held=value.signal;entered();await new Promise<void>(r=>{release=r;});return {success:true,action:value.expectedAction,hostname:value.expectedHostname};}}});
    const abort=new AbortController();const req=f.publicRequest(`${base}/orders`,p5OrderBody(q.quote_token,{payment_method:"instapay"}),{"Idempotency-Key":"native-aborted-customer-key".padEnd(40,"x")},abort.signal);
    const pending=customer(req);await start;abort.abort();const response=await pending;assert.equal(response.status,503);headers(response);assert.equal(held!.aborted,true);release();await setImmediate();await setImmediate();
    assert.equal((await f.db.prepare("SELECT count(*) n FROM orders").first<{n:number}>())!.n,2);assert.equal(f.sends(),0);
    const pre=new AbortController();pre.abort();assert.equal((await customer(f.publicRequest(quotePath,p5QuoteBody(),{},pre.signal))).status,503);
    let reading!:()=>void;const began=new Promise<void>(resolve=>{reading=resolve;});let cancelled=0;
    const stalled=new ReadableStream<Uint8Array>({pull(){reading();},cancel(){cancelled++;}},{highWaterMark:0});
    const bodyAbort=new AbortController(),basic=f.publicRequest(quotePath);
    const bodyRequest=new Request(basic.url,{method:"POST",headers:basic.headers,body:stalled,signal:bodyAbort.signal,duplex:"half"} as RequestInit);
    const waiting=f.customer(bodyRequest);await began;bodyAbort.abort();assert.equal((await waiting).status,503);await setImmediate();await setImmediate();assert.equal(cancelled,1,"abort must release the acquired JSON body reader");
  }finally{await f.mf.dispose();}
});

test("native customer startup captures config services and refuses incomplete bundle without schema work",async()=>{
  const f=await nativeCustomerFixture();try{
    for(const patch of [{admission:undefined},{quoteTokens:{}},{sender:{...f.sender,destination:"-1009999999999"}},{database:{}},{capabilities:{}},{turnstileVerifier:{}},{instructions:{}}])assert.throws(()=>createNativeCustomerApplication({...f.customerInput,...patch} as never));
    const input={...f.customerInput,orders:structuredClone(f.customerInput.orders),admission:{...f.customerInput.admission},quoteTokens:{issue:f.customerInput.quoteTokens.issue.bind(f.customerInput.quoteTokens),verify:f.customerInput.quoteTokens.verify.bind(f.customerInput.quoteTokens)}};
    const customer=createNativeCustomerApplication(input);Reflect.set(input.orders.catalog.products[0]!,"label","Mutated");input.admission.global=async()=>false;input.quoteTokens.issue=async()=>{throw new Error("Mutated");};
    const response=await customer(f.publicRequest(quotePath,p5QuoteBody()));assert.equal(response.status,200);assert.equal((await response.json()).data.lines[0].product_label,"RIGHT SOFA");
    const dependencies={repository:f.orders,quoteTokens:f.customerInput.quoteTokens,turnstileVerifier:f.customerInput.turnstileVerifier};
    assert.throws(()=>createTelegramP5PublicRequestHandler(f.input.orders,{...dependencies,instapayProof:undefined} as never));
    assert.throws(()=>createTelegramP5PublicRequestHandler(f.input.orders,{...dependencies,repository:{...dependencies.repository,hasInstapayReceiptService:()=>false}} as never));
    const legacy=createP5PublicRequestHandler(f.input.orders,dependencies),legacyQuote=await f.quote();
    const legacyResponse=await legacy(f.orderRequest(legacyQuote.quote_token,"instapay","legacy-no-proof-service-key".padEnd(40,"x")));assert.equal(legacyResponse.status,201);
    const legacyData=(await legacyResponse.json()).data;assert.equal(legacyData.payment_state,"awaiting_proof");assert.equal(legacyData.instapay,undefined,"default private-proof factory must NOT project Telegram continuation");
    const broken=createNativeCustomerApplication({...f.customerInput,database:{prepare(){throw new Error("synthetic-private-SQL-detail");},batch:async()=>{throw new Error("synthetic-private-SQL-detail");}}});
    const q=await f.quote();const failure=await broken(f.orderRequest(q.quote_token));assert.equal(failure.status,503);assert.equal((await failure.clone().json()).error.code,"service_unavailable");assert.doesNotMatch(await failure.text(),/private-SQL|SELECT|INSERT/u);headers(failure);
  }finally{await f.mf.dispose();}
});

test("native customer factory bundles for Worker without PG schema tooling or active/default entry selection",async()=>{
  const result=await build({entryPoints:["src/adapters/native-customer-application.ts"],bundle:true,write:false,metafile:true,platform:"browser",format:"esm",target:"es2022"});assert.ok(result.outputFiles[0]!.contents.byteLength>1000);
  assert.equal(Object.keys(result.metafile!.inputs).some(path=>/node_modules\/pg\/|native-application-schema|agent-a-d1\/schema|agent-b-auth\/schema/u.test(path)),false);
  for(const path of ["src/composition.ts","src/adapters/worker.ts","src/checkout/entry.ts","src/checkout/start.ts"]){const source=await readFile(path,"utf8");assert.doesNotMatch(source,/native-customer-application|createTelegramP5PublicRequestHandler/u,path);}
});


test("native customer acknowledged receipt is delivery only; exact replay and status neither resend nor mark funds paid",async()=>{
  const f=await nativeCustomerFixture();try{
    const initial=await f.order();const response=await f.customer(f.receiptRequest(initial.reference,initial.instapay.proof_upload.capability));assert.equal(response.status,200);headers(response);
    const value=await response.json();assert.equal(value.data.delivery.state,"sent");assert.equal(value.data.delivery.accepted_parts,value.data.delivery.total_parts);const sent=f.sends();assert.ok(sent>=2);
    const replay=await f.customer(f.receiptRequest(initial.reference,initial.instapay.proof_upload.capability));assert.equal(replay.status,200);assert.deepEqual((await replay.json()).data,value.data);
    const status=await f.customer(f.receiptRequest(initial.reference,initial.instapay.proof_upload.capability,true));assert.equal(status.status,200);assert.equal((await status.json()).data.delivery.state,"sent");assert.equal(f.sends(),sent);
    assert.doesNotMatch(JSON.stringify(value),/synthetic-private-file|file_id|messageId|customer_snapshot/u);
    const row=await f.db.prepare("SELECT status,payment_state FROM orders WHERE public_reference=?").bind(initial.reference).first();assert.equal(row!.status,"new");assert.equal(row!.payment_state,"awaiting_manual_check");
    const original=await f.customer(f.orderRequest((await f.quote()).quote_token));assert.equal(original.status,200);assert.equal((await original.json()).data.instapay.kind,"support_required");assert.equal(f.sends(),sent);
  }finally{await f.mf.dispose();}
});
