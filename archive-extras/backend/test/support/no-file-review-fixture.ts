/** Actual local D1 business/receipt metadata and signed synthetic staff auth. No object store/provider. */
import { createD1Fixture } from "./d1.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./access-fixtures.js";
import { TEST_P5_WORKFLOW_INPUT, p5OrderBody } from "./p5-fixtures.js";
import { upgradeNativeBusinessSchema } from "../../src/parallel/agent-a-d1/schema-upgrade.js";
import { D1OrderRepository } from "../../src/parallel/agent-a-d1/orders.js";
import { D1InstaPayRepository } from "../../src/parallel/agent-a-d1/instapay.js";
import { D1TelegramReceiptWorkflow } from "../../src/parallel/agent-a-d1/telegram-receipt.js";
import { P6ProofCapabilityService } from "../../src/workflows/p6-capability.js";
import { L4InstapayReceiptService } from "../../src/workflows/l4-instapay-receipt.js";
import { validateP5WorkflowConfig } from "../../src/workflows/p5-config.js";
import { parseP5OrderSubmission } from "../../src/workflows/p5-validation.js";
import { createP6AdminRequestHandler } from "../../src/workflows/p6-admin.js";
import { createD1P6ReviewPort } from "../../src/adapters/d1-p6-review-port.js";
import { withD1BusinessRequest } from "../../src/adapters/d1-business-request.js";
import { ADMIN_CSRF_HEADER, ADMIN_CSRF_COOKIE } from "../../src/security/admin-security.js";
export const NO_FILE_TARGET = {destination:"-1001234567890",dashboardOrigin:"https://admin.synthetic.test"};
export async function createNoFileReviewFixture() {
  const f=await createD1Fixture({migrate:false});
  try {
    await upgradeNativeBusinessSchema(f.db,{profile:"telegram"});let time=Date.now();const now=()=>time;
    const capabilities=new P6ProofCapabilityService(new Uint8Array(32).fill(23),{now,ttlSeconds:3600});
    const service=new L4InstapayReceiptService({mode:"synthetic",instructions:{version:"no-file-v1",recipientLabel:"Synthetic Recipient",recipientAddress:"transfer@synthetic.test"}},capabilities);
    const config=validateP5WorkflowConfig(TEST_P5_WORKFLOW_INPUT);
    const orders=new D1OrderRepository(f.db,config,{now,receiptDelivery:"telegram",instapayReceipts:service,telegram:NO_FILE_TARGET});
    const input=parseP5OrderSubmission(p5OrderBody("q".repeat(40),{payment_method:"instapay"})),quote=orders.quote(input);
    const initial=await orders.createOrder(input,{catalogVersion:quote.catalogVersion,items:input.items,expiresAt:quote.expiresAt},"no-file-review-order".padEnd(40,"x"),"rf_no_file_order_creation_0001");
    const row=(await f.db.prepare("SELECT id,order_id FROM payment_attempts").first<{id:string;order_id:string}>())!;
    const repository=new D1InstaPayRepository(f.db,{now,telegramReceipts:true,telegram:{target:NO_FILE_TARGET,orders}});
    const receipts=new D1TelegramReceiptWorkflow(f.db,capabilities,orders,NO_FILE_TARGET,{destination:NO_FILE_TARGET.destination,async sendText(){return {kind:"accepted",messageId:41};},async sendDocument(){return {kind:"accepted",messageId:42,fileId:"synthetic-provider-file-not-for-ui"};}},now);
    const access=await createSyntheticAccessFixture(),assertion=await access.issueAssertion(),admin={assertionVerifier:access.verifier};
    const handler=(request:Request)=>withD1BusinessRequest(f.db,request.signal,async db=> {
      const repo=new D1InstaPayRepository(db,{now,telegramReceipts:true,telegram:{target:NO_FILE_TARGET,orders:new D1OrderRepository(db,config,{now})}});
      return createP6AdminRequestHandler(TEST_ADMIN_SECURITY_INPUT,{workflow:createD1P6ReviewPort(repo)},{receiptProfile:"telegram",admin})(request);
    });
    const csrf="s".repeat(32),base="/api/v1/admin/instapay/attempts";
    const request=(path=`${base}/${row.id}`,body?:unknown,headers:Record<string,string>={})=>new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}${path}`,{
      method:body===undefined?"GET":"POST",headers:{Host:TEST_ADMIN_SECURITY_INPUT.expectedAdminHost,"Cf-Access-Jwt-Assertion":assertion,"X-Request-ID":"rf_no_file_review_request_0001",...(body===undefined?{}:{Origin:`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`,"Sec-Fetch-Site":"same-origin","Content-Type":"application/json",Cookie:`${ADMIN_CSRF_COOKIE}=${csrf}`,[ADMIN_CSRF_HEADER]:csrf}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
    async function forward() {
      if(initial.instapay?.kind!=="awaiting_proof")throw new Error("Missing initial authority");
      const submit=()=>receipts.submit(initial.instapay!.kind==="awaiting_proof"?initial.instapay!.proofUpload.capability:"",initial.reference,"no-file-review-receipt".padEnd(40,"x"),new Uint8Array([0,1]));
      let progress=await submit();for(let i=0;i<64&&progress.state!=="sent";i++){time+=3100;progress=await submit();}
      if(progress.state!=="sent")throw new Error("Synthetic delivery did not complete");
    }
    return {...f,access,assertion,admin,handler,request,base,initial,orders,repository,receipts,capabilities,now,advance:(ms:number)=>{time+=ms;},forward,config,input,quote,...row};
  }catch(error){await f.mf.dispose();throw error;}
}
