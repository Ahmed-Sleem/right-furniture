/** Actual combined installed A+B local D1. Synthetic OAuth/provider only; no Access assertion or schema-on-request. */
import { createD1Fixture } from "./d1.js";
import { upgradeNativeApplicationSchema } from "../../src/persistence/native-application-schema.js";
import { createNativeStaffApplication } from "../../src/adapters/native-staff-application.js";
import { staffD1Binding } from "../../src/adapters/d1-staff-binding.js";
import { createD1StaffAuthStore } from "../../src/parallel/agent-b-auth/d1-staff-auth-store.js";
import { D1OrderRepository } from "../../src/parallel/agent-a-d1/orders.js";
import { D1TelegramReceiptWorkflow } from "../../src/parallel/agent-a-d1/telegram-receipt.js";
import { P6ProofCapabilityService } from "../../src/workflows/p6-capability.js";
import { L4InstapayReceiptService } from "../../src/workflows/l4-instapay-receipt.js";
import { parseP5OrderSubmission } from "../../src/workflows/p5-validation.js";
import { validateP5WorkflowConfig } from "../../src/workflows/p5-config.js";
import type { AdminSiteBundle } from "../../src/admin-site/contract.js";
import { TEST_P5_WORKFLOW_INPUT, p5OrderBody } from "./p5-fixtures.js";
import { createSyntheticGithub, TEST_STAFF_AUTH_INPUT, TEST_ADMIN_ORIGIN, TEST_CSRF_TOKEN, adminRequest, loginForTest, cookieHeader } from "../parallel-agent-b/support.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER } from "../../src/security/admin-contract.js";
import { STAFF_SESSION_COOKIE } from "../../src/parallel/agent-b-auth/protocol.js";
export async function nativeStaffFixture(workspace: AdminSiteBundle = { script: {path:`/staff/assets/app-${"a".repeat(64)}.js`,body:"/* synthetic code asset */"},style:{path:`/staff/assets/app-${"b".repeat(64)}.css`,body:"body{}"}}) {
  const f = await createD1Fixture({migrate:false});
  try {
    await upgradeNativeApplicationSchema(f.db,{profile:"telegram"});
    const target = {destination:"-1001234567890",dashboardOrigin:TEST_ADMIN_ORIGIN};
    const capabilities = new P6ProofCapabilityService(new Uint8Array(32).fill(31),{ttlSeconds:3600});
    const service = new L4InstapayReceiptService({mode:"synthetic",instructions:{version:"native-staff-v1",recipientLabel:"Synthetic Recipient",recipientAddress:"synthetic@synthetic.test"}},capabilities);
    const config = validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT);
    const orders = new D1OrderRepository(f.db,config,{receiptDelivery:"telegram",instapayReceipts:service,telegram:target});
    async function seed(method: "cod" | "instapay") {
      const input = parseP5OrderSubmission(p5OrderBody("q".repeat(40),{payment_method:method})), quote=orders.quote(input);
      const initial = await orders.createOrder(input,{catalogVersion:quote.catalogVersion,items:input.items,expiresAt:quote.expiresAt},`native-staff-${method}-key`.padEnd(40,"x"),`rf_native_staff_${method}_request_0001`);
      const row = (await f.db.prepare("SELECT id,order_id FROM payment_attempts WHERE order_id=(SELECT id FROM orders WHERE public_reference=?)").bind(initial.reference).first<{id:string;order_id:string}>())!;
      return {...row, initial};
    }
    const cod=await seed("cod"),instapay=await seed("instapay");
    let admitted=true, admissionCalls=0, sends=0;
    const sender={destination:target.destination,async sendText(){sends++;return {kind:"accepted" as const,messageId:sends};},async sendDocument(){sends++;return {kind:"accepted" as const,messageId:sends,fileId:"synthetic-private-file"};}};
    const input={database:f.db,auth:TEST_STAFF_AUTH_INPUT,orders:TEST_P5_WORKFLOW_INPUT,workspace,telegram:target,capabilities,sender,admission:{async consume(){admissionCalls++;return admitted;}}};
    const github=createSyntheticGithub(), options={githubClient:github,csrfTokenFactory:()=>TEST_CSRF_TOKEN};
    const handler=createNativeStaffApplication(input,options);
    let time=Date.now();const receipts=new D1TelegramReceiptWorkflow(f.db,capabilities,orders,target,sender,()=>time);
    async function forward(){
      const initial=instapay.initial;if(initial.instapay?.kind!=="awaiting_proof")throw new Error("Missing native receipt continuation");
      const capability=initial.instapay.proofUpload.capability;
      let state="pending";for(let i=0;i<64&&state!=="sent";i++){state=(await receipts.submit(capability,initial.reference,"native-staff-forward-key".padEnd(40,"x"),new Uint8Array([0,1]))).state;time+=3100;}
      if(state!=="sent")throw new Error("Synthetic receipt did not complete");
    }
    const logged=await loginForTest(handler);if(!logged.token)throw new Error("Native session not issued");
    const cookies=cookieHeader({[STAFF_SESSION_COOKIE]:logged.token,[ADMIN_CSRF_COOKIE]:TEST_CSRF_TOKEN});
    const request=(path:string,body?:unknown,headers:Record<string,string>={})=>adminRequest(path,{method:body===undefined?"GET":"POST",headers:{Cookie:cookies,...(body===undefined?{}:{Origin:TEST_ADMIN_ORIGIN,"Content-Type":"application/json",[ADMIN_CSRF_HEADER]:TEST_CSRF_TOKEN}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})},headers);
    return {...f,input,options,handler,request,cookies,logged,cod,instapay,orders,github,capabilities,sender,target,
      store:createD1StaffAuthStore(staffD1Binding(f.db)),
      receipts,forward,
      setAdmission:(value:boolean)=>{admitted=value;}, admissionCalls:()=>admissionCalls, sends:()=>sends};
  } catch(error){await f.mf.dispose();throw error;}
}
