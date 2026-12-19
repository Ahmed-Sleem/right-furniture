/** Real local HTTPS Chromium -> synthetic OAuth -> combined native A+B -> existing no-file and recovery controllers.
 * No Access header, probe-only business routes, fetch stubs, hosted GitHub/provider or physical-phone claim. */
import assert from "node:assert/strict";
import test from "node:test";
import { buildAdminSite } from "../scripts/build-admin.js";
import { nativeStaffFixture } from "./support/native-staff-application.js";
import { createNativeHttpsBrowserFixture } from "./support/native-https-browser.js";
import { TEST_ADMIN_ORIGIN, TEST_ADMIN_HOST } from "./parallel-agent-b/support.js";
import { STAFF_AUTH_LOGIN_PATH, STAFF_AUTH_CALLBACK_PATH, STAFF_AUTH_LOGOUT_PATH, STAFF_SESSION_COOKIE } from "../src/parallel/agent-b-auth/protocol.js";

test("native staff Chromium OAuth native orders no-file navigation recovery CSRF revocation and lifecycle",{timeout:90000},async()=>{
  const built=await buildAdminSite("native-staff"),f=await nativeStaffFixture(built.bundle);
  let bridge:Awaited<ReturnType<typeof createNativeHttpsBrowserFixture>>|undefined;
  try {
    const handoff=await f.receipts.createRecoveryHandoff(f.instapay.initial.reference);
    bridge=await createNativeHttpsBrowserFixture({adminHost:TEST_ADMIN_HOST,publicHost:"github.com",assertion:"",fetch:async request=>{
      const url=new URL(request.url);
      if(url.origin==="https://github.com"&&url.pathname==="/login/oauth/authorize")return new Response(null,{status:302,headers:{Location:`${TEST_ADMIN_ORIGIN}${STAFF_AUTH_CALLBACK_PATH}?code=synthetic-native-browser-code&state=${encodeURIComponent(url.searchParams.get("state")!)}`}});
      return f.handler(request);
    }});
    const page=await bridge.context.newPage(),errors:string[]=[],external:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    await bridge.context.route("**/*",async route=>{if(![TEST_ADMIN_ORIGIN,"https://github.com"].includes(new URL(route.request().url()).origin)){external.push(route.request().url());await route.abort();}else await route.continue();});
    await page.goto(`${TEST_ADMIN_ORIGIN}${STAFF_AUTH_LOGIN_PATH}`);await page.locator('main[data-rf-state="idle"]').waitFor();
    const session=(await bridge.context.cookies()).find(c=>c.name===STAFF_SESSION_COOKIE);assert.ok(session);assert.equal(session.httpOnly,true);assert.equal(session.secure,true);
    assert.equal((await page.evaluate(()=>document.cookie)).includes(STAFF_SESSION_COOKIE),false);
    await page.getByRole("button",{name:"Connect",exact:true}).focus();await page.keyboard.press("Enter");await page.locator('main[data-rf-state="ready"]').waitFor();
    assert.match(await page.locator("main").innerText(),new RegExp(f.cod.initial.reference,"u"));
    await page.getByRole("button",{name:"InstaPay review",exact:true}).click();await page.locator('main[data-rf-state="empty"]').waitFor();
    await page.getByLabel("Payment review state").selectOption("all");await page.getByRole("button",{name:"Search",exact:true}).click();await page.locator('main[data-rf-state="ready"]').waitFor();
    await page.getByRole("button",{name:`View attempt ${f.instapay.id}`,exact:true}).click();await page.locator('main[data-rf-state="attempt_detail"]').waitFor();
    assert.equal(await page.getByRole("button",{name:"View private proof",exact:true}).count(),0);
    await page.getByRole("button",{name:"Receipt history and phone support",exact:true}).click();await page.locator('main[data-rf-state="paused"]').waitFor();
    assert.equal(await page.locator('main').count(),1);assert.equal(await page.locator('table').count(),0);
    await page.getByRole("button",{name:"Connect and load receipt history",exact:true}).click();await page.locator('main[data-rf-state="ready"]').waitFor();
    await page.getByRole("button",{name:"Review phone-verified receipt access",exact:true}).click();
    await page.getByLabel("Customer's current browser support code").fill(handoff.supportCode);
    await page.getByLabel("Brief non-sensitive recovery reason").fill("Established original phone independently contacted");
    await page.getByRole("checkbox",{name:/independently verified/u}).check();await page.getByRole("checkbox",{name:/may duplicate/u}).check();
    for(const width of [1280,360]){await page.setViewportSize({width,height:950});for(const dir of ["ltr","rtl"]){await page.locator("html").evaluate((e,v)=>e.setAttribute("dir",v),dir);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}}
    bridge.controls.loseNextMutation="partial_body";
    await page.getByRole("button",{name:"Submit: Approve receipt access",exact:true}).click();await page.locator('main[data-rf-state="uncertain"]').waitFor();
    await page.getByRole("button",{name:"Connect and load receipt history",exact:true}).click();await page.locator('main[data-rf-state="ready"]').waitFor();
    assert.match(await page.getByRole("table").innerText(),/instapay_receipt_recovery_authorized/u);
    const approval=bridge.wire.filter(r=>r.path.endsWith("authorize-recovery-handoff"));assert.equal(approval.length,1);assert.equal(approval[0]!.status,200);assert.equal(approval[0]!.hasCsrf,true);assert.equal(approval[0]!.hasCookie,true);
    assert.equal((await f.orders.getOrder(f.instapay.order_id)).paymentState,"awaiting_proof");assert.equal(f.sends(),0);
    assert.equal(await page.locator('img,input[type="file"],iframe,a[download]').count(),0);assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
    assert.equal((await page.locator("body").innerHTML()).includes(handoff.browserSecret),false);
    await page.getByRole("button",{name:"Back to staff orders",exact:true}).click();await page.locator('main[data-rf-state="idle"]').waitFor();assert.equal(await page.locator('table,input,textarea').count(),0);
    await page.getByRole("button",{name:"Connect",exact:true}).click();await page.locator('main[data-rf-state="ready"]').waitFor();
    const logout=await page.evaluate(async path=>{const csrf=document.cookie.split("; ").find(c=>c.startsWith("__Host-rf-csrf="))!.split("=")[1]!;return (await fetch(path,{method:"POST",headers:{"Content-Type":"application/json","X-RF-CSRF":csrf},body:"{}"})).status;},STAFF_AUTH_LOGOUT_PATH);assert.equal(logout,200);
    await page.getByRole("button",{name:"Refresh first page",exact:true}).click();await page.locator('main[data-rf-state="denied"]').waitFor();assert.equal(await page.locator("table").count(),0);
    await bridge.context.addCookies([session]);assert.equal((await page.evaluate(async()=>await fetch("/api/v1/admin/orders").then(r=>r.status))),401);
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true})));assert.equal(await page.locator("table,input,textarea").count(),0);
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true})));await page.locator('main[data-rf-state="idle"]').waitFor();
    assert.ok(built.metrics.javascriptBytes<192*1024);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);assert.deepEqual(bridge.errors,[]);
  }finally{if(bridge)await bridge.close();await f.mf.dispose();}
});
