/** Installed native A+B fixture. Native staff and guests use the SAME DB, target and capability authority. */
import { nativeStaffFixture } from "./native-staff-application.js";
import { createNativeCustomerApplication, type NativeCustomerApplicationInput } from "../../src/adapters/native-customer-application.js";
import { SignedP5QuoteTokens } from "../../src/workflows/p5-signed-quote.js";
import { p5OrderBody, p5QuoteBody } from "./p5-fixtures.js";
export async function nativeCustomerFixture() {
  const f = await nativeStaffFixture();
  const origin = `https://${f.input.orders.expectedPublicHost}`;
  const calls: string[] = [], ingress: Request[] = [];
  let global: boolean = true, client: boolean = true, verified = true;
  const input: NativeCustomerApplicationInput = { database: f.db, orders: structuredClone(f.input.orders), telegram: f.target, capabilities: f.capabilities,
    instructions: {mode:"synthetic",instructions:{version:"native-customer-v1",recipientLabel:"Synthetic Recipient",recipientAddress:"synthetic@synthetic.test"}},
    quoteTokens: new SignedP5QuoteTokens(new Uint8Array(32).fill(43), f.input.orders), sender: f.sender,
    turnstileVerifier: { async verify(value) { calls.push(`verify:${value.expectedAction}`); return {success:verified,action:value.expectedAction,hostname:value.expectedHostname}; } },
    admission: { async global({action}) { calls.push(`global:${action}`); return global; }, async client({action,request}) { calls.push(`client:${action}`); ingress.push(request); return client; } },
  };
  const handler = createNativeCustomerApplication(input);
  const request = (path: string, body: unknown = {}, headers: Record<string,string> = {}, signal?: AbortSignal) => new Request(`${origin}${path}`, {
    method:"POST",headers:{Host:input.orders.expectedPublicHost,Origin:origin,"Content-Type":"application/json","Sec-Fetch-Site":"same-origin",...headers},
    body:JSON.stringify(body), ...(signal === undefined ? {} : {signal}),
  });
  async function quote() { const response = await handler(request("/api/v1/public/checkout/quote",p5QuoteBody())); if(response.status!==200)throw new Error(`Native quote ${response.status}: ${await response.text()}`);return (await response.json()).data; }
  const orderRequest = (token:string, method="instapay",key="native-customer-order-key".padEnd(40,"x"))=> request("/api/v1/public/orders",p5OrderBody(token,{payment_method:method}),{"Idempotency-Key":key});
  async function order(method="instapay",key?:string) { const q=await quote();const response=await handler(orderRequest(q.quote_token,method,key));if(response.status!==201)throw new Error(`Native order ${response.status}: ${await response.text()}`);return (await response.json()).data; }
  const receiptRequest=(reference:string,capability:string,statusOnly=false,key="native-customer-receipt-key".padEnd(40,"x"))=>{
    const form=new FormData();form.set("capability",capability);form.set("turnstile_token","synthetic-turnstile-token");
    if(!statusOnly)form.set("proof",new Blob([new Uint8Array([0,1,255])],{type:"application/octet-stream"}),"opaque.bin");
    return new Request(`${origin}/api/v1/public/orders/${reference}/instapay-receipt${statusOnly?"/status":""}`,{method:"POST",headers:{Host:input.orders.expectedPublicHost,Origin:origin,"Sec-Fetch-Site":"same-origin","Idempotency-Key":key},body:form});
  };
  return {...f,customerInput:input,customer:handler,publicRequest:request,quote,order,orderRequest,receiptRequest,calls,ingress,
    setLimits:(g:boolean,c:boolean)=>{global=g;client=c;},setVerified:(value:boolean)=>{verified=value;}};
}
