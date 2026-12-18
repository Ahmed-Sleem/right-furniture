import { D1OrderRepository } from "../src/parallel/agent-a-d1/orders.js";
import { D1InstaPayRepository } from "../src/parallel/agent-a-d1/instapay.js";
import { createAdminShellRequestHandler } from "../src/security/admin-shell.js";
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { createNativeHttpsBrowserFixture } from "./support/native-https-browser.js";
import { createAdminSiteRequestHandler } from "../src/admin-site/handler.js";
import { buildAdminSite } from "../scripts/build-admin.js";
import { observeL5Browser } from "./support/l5-browser-fixture.js";
/** Hidden metadata-only staff profile: real native authority/HTTP, existing DOM owner and real HTTPS Chromium. */
import assert from "node:assert/strict";
import test from "node:test";
import { p8PaymentStatusLabel } from "../src/workspace/p8-presentation.js";
import { JSDOM } from "jsdom";
import { projectP6NoFileReview, type P6ReviewSummary, p6ReceiptEvidenceLabel, P6_RECEIPT_EVIDENCE } from "../src/workflows/p6-review.js";
import { adminInstapayAttempt, adminInstapayPage, adminInstapayFilter, adminInstapayCommand } from "../src/admin/instapay-model.js";
import { AdminOrdersController, type AdminOrdersSession } from "../src/admin/orders-controller.js";
import { type AdminSessionState } from "../src/admin/session.js";
import { type P8AdminCommand, type P8AdminRead, type P8HttpResponse } from "../src/workspace/p8-contract.js";
import { createP6AdminRequestHandler } from "../src/workflows/p6-admin.js";
import { createD1P6ReviewPort } from "../src/adapters/d1-p6-review-port.js";
import { D1DomainError, D1ServiceUnavailableError } from "../src/parallel/agent-a-d1/errors.js";
import { P6DomainError } from "../src/workflows/p6-repository.js";
import { ADMIN_CSRF_HEADER } from "../src/security/admin-security.js";
import { TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";
import { createNoFileReviewFixture } from "./support/no-file-review-fixture.js";
const id="30000000-0000-7000-8000-000000000001",orderId="20000000-0000-7000-8000-000000000001";
function summary():P6ReviewSummary {return {attemptId:id,orderId,reference:"RF-NO-FILE-SYNTHETIC",orderStatus:"new",revision:2,transferCode:"RF-EXACT-1234",expectedAmountPiastres:3590000,currency:"EGP",paymentState:"awaiting_manual_check",createdAt:"2027-04-15T09:00:00.123456Z",hasProof:false,telegramReceiptForwarded:true,canConfirm:true,canReject:true};}
const wire=()=>projectP6NoFileReview(summary());
const state=(root:HTMLElement)=>root.querySelector("main")?.getAttribute("data-rf-state");
const tick=()=>new Promise<void>(r=>setImmediate(r));
function button(root:HTMLElement,label:string) {const found=[...root.querySelectorAll("button")].find(b=>b.textContent===label);assert.ok(found,label);return found;}
function noFiles(root:HTMLElement) {assert.equal(root.querySelector('img,video,iframe,object,embed,input[type="file"],a[href*="/proof"],a[download]'),null);assert.doesNotMatch(root.textContent??"",/View private proof|Hide private proof|synthetic-provider-file-not-for-ui/u);}
class Session implements AdminOrdersSession {
  data:unknown=wire();current:AdminSessionState={kind:"idle"};commands:P8AdminCommand[]=[];proofs=0;
  readReply:((input:P8AdminRead)=>Promise<P8HttpResponse>)|undefined;
  reply:()=>Promise<P8HttpResponse>=async()=>{this.data={...wire(),payment_state:"paid",revision:3,can_confirm:false,can_reject:false};return {status:200,data:{payment_state:"paid",revision:3}};};
  async connect(){this.current={kind:"ready",actor:{id:"staff",capability:"staff"}};return true;}
  snapshot(){return this.current;}
  async read(input:P8AdminRead){return this.readReply?this.readReply(input):{status:200,data:input.kind==="instapay_attempt"?this.data:[this.data]};}
  async command(command:P8AdminCommand){this.commands.push(command);return this.reply();}
  async proof():Promise<never>{this.proofs++;throw new Error("No-file profile must not request a file");}
  close(){this.current={kind:"closed"};}
}
async function ui(session=new Session()) {
  const window=new JSDOM("<div id=app></div>",{url:"https://admin.synthetic.test/staff/",pretendToBeVisual:true}).window;
  let objects=0;window.URL.createObjectURL=()=>{objects++;return "blob:forbidden";};window.URL.revokeObjectURL=()=>{throw new Error("No blob should exist");};
  const root=window.document.getElementById("app")!,controller=new AdminOrdersController(root,session,"telegram");
  await controller.selectSection("instapay");await controller.connect();
  return {window,root,controller,session,objects:()=>objects,close(){controller.destroy();window.close();}};
}

test("no-file review projection distinguishes current/historical evidence and allowlists metadata without private/provider authority",()=>{
  for(const [input,evidence] of [[summary(),"telegram_forwarded"],[{...summary(),telegramReceiptForwarded:false,canConfirm:false,canReject:false},"telegram_unconfirmed"],[{...summary(),hasProof:true,telegramReceiptForwarded:undefined},"legacy_private"],[{...summary(),telegramReceiptForwarded:undefined,canConfirm:false,canReject:false},"none"]] as const) {
    const projected=projectP6NoFileReview({...input,capability:"SECRET",proof_path:"SECRET",file_id:"SECRET"} as unknown as P6ReviewSummary);
    assert.equal(projected.receipt_evidence,evidence);assert.equal(projected.receipt_profile,"telegram");assert.ok(p6ReceiptEvidenceLabel(evidence));
    for(const key of ["has_proof","proof_path","telegram_receipt_forwarded","capability","file_id"])assert.equal(key in projected,false,key);
    assert.equal(JSON.stringify(projected).includes("SECRET"),false);
  }
  assert.throws(()=>projectP6NoFileReview({...summary(),hasProof:true}));
});

test("no-file review model rejects profile confusion, file-bearing fields and contradictory authority but preserves exact confirmation",()=>{
  const detail=adminInstapayAttempt(wire(),id,"telegram");assert.deepEqual(detail.allowedActions,["instapay_confirm","instapay_reject"]);
  assert.deepEqual(adminInstapayCommand(detail,"instapay_confirm","",true),{kind:"instapay_confirm",attemptId:id,expectedRevision:2,externalMatchConfirmed:true,transferCode:"RF-EXACT-1234",amountPiastres:3590000});
  assert.throws(()=>adminInstapayCommand(detail,"instapay_confirm","",false));
  for(const change of [{receipt_profile:"private"},{has_proof:true},{proof_path:"/proof"},{capability:"SECRET"},{receipt_evidence:"unknown"},{receipt_evidence:"telegram_unconfirmed"},{can_reject:false},{payment_state:"paid"},{transfer_code:null},{expected_amount_piastres:0}])assert.throws(()=>adminInstapayAttempt({...wire(),...change},id,"telegram"));
  assert.throws(()=>adminInstapayAttempt(wire(),id));assert.throws(()=>adminInstapayAttempt(wire(),orderId,"telegram"));
  assert.throws(()=>adminInstapayAttempt({has_proof:true},id,"telegram"));
  assert.throws(()=>adminInstapayPage([],undefined,adminInstapayFilter(),"unknown" as never));
  assert.equal(adminInstapayPage([wire()],undefined,adminInstapayFilter(),"telegram").attempts.length,1);
  assert.throws(()=>adminInstapayPage([{...wire(),file_id:"SECRET"}],undefined,adminInstapayFilter(),"telegram"));
  assert.throws(()=>adminInstapayPage(Array(51).fill(wire()),undefined,adminInstapayFilter(),"telegram"));
});

test("no-file review native protected reads require complete forwarding and never mount any proof file route",async()=>{
  const f=await createNoFileReviewFixture();try {
    const pending=await f.handler(f.request());assert.equal(pending.status,200);assert.equal((await pending.json()).data.receipt_evidence,"telegram_unconfirmed");
    await f.forward();
    const response=await f.handler(f.request());assert.equal(response.status,200);assert.equal(response.headers.get("Cache-Control"),"no-store");assert.equal(response.headers.get("X-Content-Type-Options"),"nosniff");
    const data=(await response.json()).data;assert.equal(data.receipt_evidence,"telegram_forwarded");assert.equal(data.can_confirm,true);assert.equal(data.has_proof,undefined);assert.equal(data.proof_path,undefined);assert.doesNotMatch(JSON.stringify(data),/file_id|capability|synthetic-provider|document|https:/u);
    const list=await f.handler(f.request(f.base));assert.deepEqual((await list.json()).data,[data]);
    for(const path of [`${f.base}/${f.id}/proof`,`${f.base}/${f.id}/proof?download=1`,`${f.base}/${f.id}/proof/`])assert.equal((await f.handler(f.request(path))).status,404);
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM proof_objects").first<{n:number}>())!.n,0);
    assert.equal((await f.handler(f.request(undefined,undefined,{"Cf-Access-Jwt-Assertion":""}))).status,401);
    assert.equal((await f.handler(f.request(undefined,undefined,{Host:"public.synthetic.test"}))).status,404);
  }finally{await f.mf.dispose();}
});

test("no-file review native confirmation/rejection retain exact funds revision CSRF audit and separate lifecycle authority",async()=>{
  const f=await createNoFileReviewFixture();try {
    await f.forward();const review=await f.repository.getReviewAttempt(f.id),path=`${f.base}/${f.id}/confirm`;
    const body={expected_revision:review.revision,external_match_confirmed:true,transfer_code:review.transferCode,amount_piastres:review.expectedAmountPiastres};
    const before=JSON.stringify((await f.db.prepare("SELECT * FROM payment_attempts").all()).results);
    for(const [change,status] of [[{transfer_code:"RF-WRONG"},422],[{amount_piastres:1},422],[{external_match_confirmed:false},400],[{expected_revision:review.revision-1},409]] as const)assert.equal((await f.handler(f.request(path,{...body,...change}))).status,status);
    assert.equal((await f.handler(f.request(path,body,{[ADMIN_CSRF_HEADER]:"wrong"}))).status,403);
    assert.equal(JSON.stringify((await f.db.prepare("SELECT * FROM payment_attempts").all()).results),before);
    await f.db.prepare("CREATE TRIGGER nofile_fault BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'synthetic SQL secret'); END").run();
    const failed=await f.handler(f.request(path,body));assert.equal(failed.status,503);assert.doesNotMatch(await failed.text(),/synthetic|SQL|secret/u);assert.equal(JSON.stringify((await f.db.prepare("SELECT * FROM payment_attempts").all()).results),before);await f.db.prepare("DROP TRIGGER nofile_fault").run();
    assert.equal((await f.handler(f.request(path,body))).status,200);assert.equal((await f.handler(f.request(path,body))).status,422);
    const order=(await f.db.prepare("SELECT status,payment_state FROM orders").first<{status:string;payment_state:string}>())!;assert.deepEqual(order,{status:"new",payment_state:"paid"});
  }finally{await f.mf.dispose();}
});

test("no-file review handler needs no file dependency and cannot enable legacy proof routes by accident",async()=>{
  const f=await createNoFileReviewFixture();try {
    let reads=0;const workflow={...createD1P6ReviewPort(f.repository),async readPrivateProof(){reads++;throw new Error("SECRET");}};
    const handler=createP6AdminRequestHandler(TEST_ADMIN_SECURITY_INPUT,{workflow},{receiptProfile:"telegram",admin:f.admin});
    assert.equal((await handler(f.request(`${f.base}/${f.id}/proof`))).status,404);assert.equal(reads,0);
    assert.throws(()=>createP6AdminRequestHandler(TEST_ADMIN_SECURITY_INPUT,{workflow:createD1P6ReviewPort(f.repository)}));
    assert.throws(()=>createP6AdminRequestHandler(TEST_ADMIN_SECURITY_INPUT,{workflow},{receiptProfile:"bad" as never}));
    assert.throws(()=>createP6AdminRequestHandler(TEST_ADMIN_SECURITY_INPUT,{workflow},{receiptProfile:null as never}));
    const legacy=createP6AdminRequestHandler(TEST_ADMIN_SECURITY_INPUT,{workflow},{admin:f.admin});assert.equal((await legacy(f.request(`${f.base}/${f.id}/proof`))).status,500);assert.equal(reads,1);
  }finally{await f.mf.dispose();}
});

test("no-file native port preserves only review error vocabulary and never passes raw errors or private methods",async()=>{
  const repository={async listReviewAttempts(){return {items:[]};},async getReviewAttempt(){return summary();},async confirmInstapay(){return {paymentState:"paid" as const,revision:3};},async rejectInstapay(){return {paymentState:"rejected" as const,revision:3};}};
  const port=createD1P6ReviewPort(repository);assert.deepEqual(Object.keys(port).sort(),["confirmInstapay","getReviewAttempt","listReviewAttempts","rejectInstapay"]);
  for(const error of [new D1DomainError("not_found"),new D1DomainError("revision_conflict"),new D1DomainError("invalid_transition"),new D1DomainError("invalid_submission"),new D1DomainError("quote_stale"),new D1ServiceUnavailableError(),new Error("SECRET SQL")]) {
    const next=createD1P6ReviewPort({...repository,async getReviewAttempt(){throw error;}});
    await assert.rejects(()=>next.getReviewAttempt(id),(result:unknown)=>result instanceof P6DomainError&&result.code===(error instanceof D1DomainError&&["not_found","revision_conflict","invalid_transition","invalid_submission"].includes(error.code)?error.code:"service_unavailable")&&!result.message.includes("SECRET"));
  }
  assert.equal((await port.rejectInstapay(id,2,"Mismatch",{actorId:"staff",requestId:"rf_review_port_request_0001"})).paymentState,"rejected");
});

test("no-file staff DOM displays evidence without any viewer and direct or stale proof actions cannot fetch or allocate blobs",async()=>{
  const f=await ui();try {
    noFiles(f.root);await f.controller.openAttempt(id);assert.equal(state(f.root),"attempt_detail");assert.match(f.root.textContent!,/staff Telegram|received funds/u);noFiles(f.root);
    await f.controller.showProof();f.controller.hideProof(true);noFiles(f.root);assert.equal(f.session.proofs,0);assert.equal(f.objects(),0);
    for(const evidence of P6_RECEIPT_EVIDENCE) {
      f.session.data={...wire(),receipt_evidence:evidence,can_confirm:false,can_reject:false};await f.controller.reload();assert.ok(f.root.textContent!.includes(p6ReceiptEvidenceLabel(evidence)));noFiles(f.root);
    }
    f.controller.clear();await f.controller.showProof();assert.equal(state(f.root),"paused");assert.equal(f.session.proofs,0);assert.equal(f.objects(),0);assert.ok(!f.root.textContent!.includes("RF-NO-FILE"));
  }finally{f.close();}
});

test("no-file staff DOM exact manual action is deliberate, reloads authority and never advances lifecycle locally",async()=>{
  const f=await ui();try {
    await f.controller.openAttempt(id);button(f.root,"Record external payment match").click();assert.equal(state(f.root),"review");noFiles(f.root);
    assert.match(f.root.textContent!,/RF-EXACT-1234/);assert.match(f.root.textContent!,/35,900\.00|35900\.00/u);
    await f.controller.submit("",false);assert.equal(f.session.commands.length,0);
    await f.controller.submit("",true);assert.equal(f.session.commands.length,1);assert.deepEqual(f.session.commands[0],{kind:"instapay_confirm",attemptId:id,expectedRevision:2,externalMatchConfirmed:true,transferCode:"RF-EXACT-1234",amountPiastres:3590000});
    assert.equal(state(f.root),"attempt_detail");assert.ok(f.root.textContent!.includes(p8PaymentStatusLabel("paid")));assert.match(f.root.textContent!,/new/u);noFiles(f.root);
    assert.equal(f.session.proofs,0);assert.equal(f.objects(),0);
  }finally{f.close();}
});

test("no-file staff DOM rejects mismatched payloads and erases records on stale responses, denial and uncertain decisions",async()=>{
  for(const status of [409,422,503,401]) {
    const f=await ui();try {
      await f.controller.openAttempt(id);f.controller.review("instapay_confirm");f.session.reply=async()=>({status});await f.controller.submit("",true);
      assert.equal(state(f.root),status===409?"conflict":status===422?"rejected":status===401?"denied":"uncertain");noFiles(f.root);assert.ok(!f.root.textContent!.includes("RF-NO-FILE"));assert.equal(f.session.commands.length,1);
    }finally{f.close();}
  }
  const f=await ui();try {
    let release!:(value:P8HttpResponse)=>void;f.session.readReply=async()=>new Promise(r=>{release=r;});const pending=f.controller.openAttempt(id);await tick();f.controller.clear();release({status:200,data:wire()});await pending;assert.equal(state(f.root),"paused");assert.ok(!f.root.textContent!.includes("RF-NO-FILE"));
  }finally{f.close();}
  const bad=new Session();bad.data={...wire(),proof_path:"SECRET"};const g=await ui(bad);try{assert.equal(state(g.root),"error");noFiles(g.root);assert.ok(!g.root.textContent!.includes("SECRET"));}finally{g.close();}
});


test("no-file staff real HTTPS browser confirms native receipt evidence with cookies/CSRF/keyboard and never requests a file",{timeout:90000},async()=>{
  const f=await createNoFileReviewFixture();let bridge:Awaited<ReturnType<typeof createNativeHttpsBrowserFixture>>|undefined;
  try {
    await f.forward();const {bundle}=await buildAdminSite();
    // Test-only alternate entry uses the SAME controller/session/view; no production build/profile selector added.
    const built=await build({stdin:{contents:'import "./src/admin/browser-validation.js";import {AdminOrdersController} from "./src/admin/orders-controller.js";new AdminOrdersController(document.getElementById("rf-admin-app"),undefined,"telegram");',resolveDir:process.cwd()},bundle:true,write:false,platform:"browser",format:"iife",target:"es2022",minify:true});
    const body=built.outputFiles[0]!.text,script={body,path:`/staff/assets/app-${createHash("sha256").update(body).digest("hex")}.js`};
    const bootstrap=createAdminShellRequestHandler(TEST_ADMIN_SECURITY_INPUT,f.admin);
    const site=createAdminSiteRequestHandler(TEST_ADMIN_SECURITY_INPUT,f.admin,{script,style:bundle.style});
    bridge=await createNativeHttpsBrowserFixture({adminHost:TEST_ADMIN_SECURITY_INPUT.expectedAdminHost,assertion:f.assertion,fetch:request=>new URL(request.url).pathname.startsWith("/staff/")?site(request):new URL(request.url).pathname==="/api/v1/admin/bootstrap"?bootstrap(request):f.handler(request)});
    const page=await bridge.context.newPage();await observeL5Browser(page);const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
    const activate=async(label:string)=>{const target=page.getByRole("button",{name:label,exact:true});for(let i=0;i<60;i++){if(await target.evaluate(e=>document.activeElement===e)){await page.keyboard.press("Enter");return;}await page.keyboard.press("Tab");}assert.fail(`Unreachable keyboard control: ${label}`);};
    await page.goto("https://admin.synthetic.test/staff/");await page.locator('main[data-rf-state="idle"]').waitFor();await activate("InstaPay review");await activate("Connect");await page.locator('main[data-rf-state="ready"]').waitFor();
    await activate(`View attempt ${f.id}`);await page.locator('main[data-rf-state="attempt_detail"]').waitFor();assert.match(await page.locator("main").innerText(),/Receipt forwarded to staff Telegram/u);
    for(const width of [390,1280]){await page.setViewportSize({width,height:900});assert.equal(await page.locator('img,input[type="file"],a[download]').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
    await activate("Record external payment match");await page.locator('main[data-rf-state="review"]').waitFor();await page.keyboard.press("Space");await activate("Submit: Record external payment match");await page.locator('main[data-rf-state="attempt_detail"]').waitFor();
    assert.ok((await page.locator("main").innerText()).includes(p8PaymentStatusLabel("paid")));assert.equal((await f.repository.getReviewAttempt(f.id)).paymentState,"paid");
    assert.equal((await f.db.prepare("SELECT status FROM orders").first<{status:string}>())!.status,"new");
    assert.ok(bridge.wire.some(r=>r.path.endsWith("/confirm")&&r.hasCsrf&&r.hasCookie&&r.status===200));assert.equal(bridge.wire.some(r=>r.path.includes("/proof")),false);
    assert.deepEqual(await page.evaluate(()=>{const o=(window as unknown as {rfBrowserObservations:{created:number;active:number}}).rfBrowserObservations;return [o.created,o.active];}),[0,0]);
    await activate("Clear workspace");await page.locator('main[data-rf-state="paused"]').waitFor();assert.ok(!(await page.locator("main").innerText()).includes(f.initial.reference));assert.deepEqual(errors,[]);assert.deepEqual(bridge.errors,[]);
  }finally{await bridge?.close();await f.mf.dispose();}
});


test("no-file native history preserves legacy private evidence as metadata and permits audited rejection without file access",async()=>{
  const f=await createNoFileReviewFixture();try {
    const orders=new D1OrderRepository(f.db,f.config,{now:f.now});
    const legacy=await orders.createOrder(f.input,{catalogVersion:f.quote.catalogVersion,items:f.input.items,expiresAt:f.quote.expiresAt},"no-file-legacy-history".padEnd(40,"x"),"rf_no_file_legacy_history_0001");
    const row=(await f.db.prepare("SELECT a.id FROM payment_attempts a JOIN orders o ON o.id=a.order_id WHERE o.public_reference=?").bind(legacy.reference).first<{id:string}>())!;
    const repository=new D1InstaPayRepository(f.db,{now:f.now});
    const metadata={mediaType:"image/png" as const,byteSize:58,width:2,height:2,checksumSha256:"a".repeat(64)};
    const claims=await repository.prepareCapability(row.id,legacy.reference,new Date(f.now()+3600000).toISOString()),reserved=await repository.reserveProof(claims,metadata);await repository.finalizeProof(reserved.proofId,metadata);
    const path=`${f.base}/${row.id}`,response=await f.handler(f.request(path));assert.equal(response.status,200);const data=(await response.json()).data;
    assert.equal(data.receipt_evidence,"legacy_private");assert.equal(data.has_proof,undefined);assert.equal(data.proof_path,undefined);assert.equal(data.can_reject,true);
    const original=JSON.stringify((await f.db.prepare("SELECT * FROM proof_objects").all()).results);
    const rejected=await f.handler(f.request(`${path}/reject`,{expected_revision:data.revision,rejection_reason:"No matching external funds"}));assert.equal(rejected.status,200);
    assert.equal(JSON.stringify((await f.db.prepare("SELECT * FROM proof_objects").all()).results),original);
    assert.equal((await f.handler(f.request(`${path}/proof`))).status,404);assert.equal((await f.repository.getReviewAttempt(row.id)).paymentState,"rejected");
    assert.equal((await f.db.prepare("SELECT count(*) AS n FROM audit_events WHERE action='instapay_manually_rejected'").first<{n:number}>())!.n,1);
  }finally{await f.mf.dispose();}
});


test("no-file staff injection admits a file-free session but private/default or unknown profiles cannot silently downgrade",()=>{
  const window=new JSDOM("<div id=app></div>",{url:"https://admin.synthetic.test/staff/",pretendToBeVisual:true}).window;
  const root=window.document.getElementById("app")!,session:AdminOrdersSession={async connect(){return false;},async read(){return {status:503};},async command(){return {status:503};},snapshot(){return {kind:"idle"};},close(){}};
  try {
    assert.throws(()=>new AdminOrdersController(root,session));assert.throws(()=>new AdminOrdersController(root,session,"unknown" as never));
    let controller:AdminOrdersController|undefined;assert.doesNotThrow(()=>{controller=new AdminOrdersController(root,session,"telegram");});noFiles(root);assert.equal(state(root),"idle");controller!.destroy();
  }finally{window.close();}
});
