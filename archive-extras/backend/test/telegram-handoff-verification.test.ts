/** Shared real widget/client/HTTP integration with test-only provider and workflow; not live verification or mounted checkout. */
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { TurnstileCheckoutVerification, type CheckoutTurnstileApi, type CheckoutTurnstileParameters } from "../src/checkout/verification.js";
import { TelegramHandoffClient } from "../src/checkout/telegram-handoff.js";
import { TELEGRAM_HANDOFF_CREATE_ACTION, TELEGRAM_HANDOFF_REDEEM_ACTION } from "../src/workflows/telegram-handoff-contract.js";
import { createTelegramHandoffPublicRequestHandler } from "../src/workflows/telegram-handoff-http.js";
import { validateP5WorkflowConfig } from "../src/workflows/p5-config.js";
import { TEST_P5_WORKFLOW_INPUT } from "./support/p5-fixtures.js";
function fixture() {
  const dom = new JSDOM("<div id=widget></div>", { url: "https://www.synthetic-shop.test/", pretendToBeVisual: true });
  const host=dom.window.document.getElementById("widget")!; let time=0;
  const records: CheckoutTurnstileParameters[]=[]; const removed:string[]=[];
  const control={token:"synthetic-fresh-widget-token", removeFails:false};
  const api:CheckoutTurnstileApi={render:(_host,p)=>{records.push(p);return `widget-${records.length}`;},getResponse:()=>control.token,remove:(id)=>{removed.push(id);if(control.removeFails)throw new Error("private provider detail");}};
  const config={sitekey:"synthetic-public-key",orderAction:"checkout_order",now:()=>time};
  const adapter=new TurnstileCheckoutVerification(api,config);
  return {dom,host,records,removed,control,adapter,api,config,advance(ms:number){time+=ms;},solve(){records.at(-1)!.callback();},close(){dom.window.close();}};
}
test("Handoff verification fixed purposes share single-use lifecycle without order proof action confusion",()=>{
  const f=fixture();try{
    for(const [purpose,action]of [["create",TELEGRAM_HANDOFF_CREATE_ACTION],["redeem",TELEGRAM_HANDOFF_REDEEM_ACTION]]as const){
      const widget=f.adapter.mountHandoff(f.host,purpose);const p=f.records.at(-1)!;
      assert.equal(p.action,action);assert.equal(p["response-field"],false);assert.equal(p.retry,"never");assert.equal(p["refresh-expired"],"manual");assert.equal(p["refresh-timeout"],"manual");
      assert.equal(widget.takeToken(),undefined);f.solve();assert.equal(widget.takeToken(),f.control.token);assert.equal(widget.takeToken(),undefined);
      widget.reset();assert.equal(f.records.at(-1)!.action,action);assert.equal(widget.takeToken(),undefined);f.solve();assert.equal(widget.takeToken(),f.control.token);widget.destroy();
    }
    for(const orderAction of [TELEGRAM_HANDOFF_CREATE_ACTION,TELEGRAM_HANDOFF_REDEEM_ACTION])assert.throws(()=>new TurnstileCheckoutVerification(f.api,{...f.config,orderAction}),/Security verification is unavailable/u);
    assert.throws(()=>f.adapter.mountHandoff(f.host,"unknown"as"create"));
    assert.throws(()=>f.adapter.mount(f.host,"create"as"order"));
    assert.equal(f.records.length,4);assert.equal(f.removed.length,4);
  }finally{f.close();}
});
test("Handoff verification preserves shared cross-purpose ownership stale epoch invalidation and permanent poison",()=>{
  const f=fixture();try{
    const widget=f.adapter.mountHandoff(f.host,"create");
    assert.throws(()=>f.adapter.mount(f.host,"proof"));assert.throws(()=>f.adapter.mountHandoff(f.host,"redeem"));
    const other=new TurnstileCheckoutVerification(f.api,f.config);assert.throws(()=>other.mountHandoff(f.host,"create"));
    const old=f.records[0]!;f.solve();widget.reset();old.callback();assert.equal(widget.takeToken(),undefined);
    f.solve();old["expired-callback"]();assert.equal(widget.takeToken(),f.control.token);
    f.control.removeFails=true;assert.throws(()=>widget.destroy(),/Security verification is unavailable/u);
    assert.throws(()=>other.mountHandoff(f.host,"redeem"));widget.destroy();
  }finally{f.close();}
});
test("Handoff verification rejects malformed tokens failed epochs local expiry detached and hidden containers",()=>{
  for(const value of ["short","a".repeat(2049),"a".repeat(20)+"\n","é".repeat(20)]){
    const f=fixture();try{const widget=f.adapter.mountHandoff(f.host,"redeem");f.control.token=value;f.solve();assert.equal(widget.takeToken(),undefined,value.length.toString());assert.equal(widget.takeToken(),undefined);widget.destroy();}finally{f.close();}
  }
  for(const event of ["error-callback","expired-callback","timeout-callback","unsupported-callback"]as const){
    const f=fixture();try{const widget=f.adapter.mountHandoff(f.host,"create");f.solve();f.records[0]![event]();f.solve();assert.equal(widget.takeToken(),undefined);widget.destroy();}finally{f.close();}
  }
  const f=fixture();try{
    const widget=f.adapter.mountHandoff(f.host,"create");f.solve();f.advance(300000);assert.equal(widget.takeToken(),undefined);widget.destroy();
    f.host.remove();assert.throws(()=>f.adapter.mountHandoff(f.host,"create"));f.dom.window.document.body.append(f.host);
    Object.defineProperty(f.dom.window.document,"hidden",{value:true});assert.throws(()=>f.adapter.mountHandoff(f.host,"redeem"));
  }finally{f.close();}
});
test("Handoff explicit widget token client HTTP pipeline verifies distinct actions through existing handoff endpoints",async()=>{
  const f=fixture();const config=validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT);let mono=0;const now=Date.parse("2026-11-29T12:00:00Z");let calls=0;
  const issued=new Map<string,string>();const actions:string[]=[];
  const handler=createTelegramHandoffPublicRequestHandler(config,{admission:{global:async()=>true,client:async()=>true},turnstileVerifier:{verify:async(input)=>{const action=issued.get(input.token);issued.delete(input.token);actions.push(input.expectedAction);return {success:action===input.expectedAction,action,hostname:input.expectedHostname};}},withWorkflow:async(_signal,work)=>await work({createRecoveryHandoff:async()=>({supportCode:"0123-4567-89AB",browserSecret:"a".repeat(64),expiresAt:new Date(now+600000).toISOString(),pollAfterSeconds:5}),redeemRecoveryHandoff:async()=>({state:"ready",reference:"RF-ORDER-SYNTHETIC",proofUpload:{capability:"synthetic-continuation",expiresAt:new Date(now+3600000).toISOString()}})})});
  const client=new TelegramHandoffClient("RF-ORDER-SYNTHETIC",{clock:()=>mono,now:()=>now+mono,fetcher:async(path,init)=>{calls++;const headers=new Headers(init.headers);headers.set("Host",config.expectedPublicHost);headers.set("Origin",config.expectedPublicOrigin);return await handler(new Request(config.expectedPublicOrigin+path,{...init,headers}));}});
  try{
    const create=f.adapter.mountHandoff(f.host,"create");f.solve();const first=create.takeToken()!;issued.set(first,f.records.at(-1)!.action);
    assert.equal((await client.create(first)).phase,"waiting");assert.equal(create.takeToken(),undefined);create.destroy();
    const redeem=f.adapter.mountHandoff(f.host,"redeem");f.control.token="synthetic-fresh-redeem-token";f.solve();const second=redeem.takeToken()!;issued.set(second,f.records.at(-1)!.action);mono+=5000;
    assert.equal((await client.check(second)).phase,"ready");assert.equal(client.takeContinuation()?.capability,"synthetic-continuation");assert.deepEqual(actions,[TELEGRAM_HANDOFF_CREATE_ACTION,TELEGRAM_HANDOFF_REDEEM_ACTION]);assert.equal(calls,2);redeem.destroy();
  }finally{client.close();f.close();}
});
