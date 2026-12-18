/** Exact external match across validation, protected HTTP, workflow and locked PG authority. Native uses the same policy. */
import assert from "node:assert/strict";
import test from "node:test";
import { parseP6Confirmation,parseP6ExternalMatch } from "../src/workflows/p6-validation.js";
import { P6DomainError } from "../src/workflows/p6-repository.js";
import { createNodeP6AdminHandler } from "../src/adapters/p6-node.js";
import { TEST_ADMIN_SECURITY_INPUT,createSyntheticAccessFixture } from "./support/access-fixtures.js";
import { ADMIN_CSRF_COOKIE,ADMIN_CSRF_HEADER } from "../src/security/admin-security.js";
import { P6_ATTEMPT_ID,P6_ORDER_REFERENCE,P6_NOW,P6_CSRF_TOKEN,createP6SyntheticStore,p6Png } from "./support/p6-fixtures.js";
const code="RF-SYNTHETIC-TRANSFER-0001";
const match={externalMatchConfirmed:true as const,transferCode:code,amountPiastres:350000};
const body={expected_revision:2,external_match_confirmed:true,transfer_code:code,amount_piastres:350000};
const context={actorId:"synthetic-staff",requestId:"rf_matched_review_request_0001"};
async function fixture() {
  const store=await createP6SyntheticStore();try {
    const capability=await store.workflow.issueUploadCapability(P6_ATTEMPT_ID,P6_ORDER_REFERENCE);await store.workflow.submitProof(capability.capability,[p6Png()]);
    const access=await createSyntheticAccessFixture(),assertion=await access.issueAssertion();
    const handler=createNodeP6AdminHandler(TEST_ADMIN_SECURITY_INPUT,{workflow:store.workflow},{admin:{assertionVerifier:access.verifier,now:()=>P6_NOW}});
    const request=(input:unknown,headers:Record<string,string>={})=>new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}/api/v1/admin/instapay/attempts/${P6_ATTEMPT_ID}/confirm`,{
      method:"POST",headers:{Host:TEST_ADMIN_SECURITY_INPUT.expectedAdminHost,Origin:`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`,"Sec-Fetch-Site":"same-origin","Content-Type":"application/json","Cf-Access-Jwt-Assertion":assertion,Cookie:`${ADMIN_CSRF_COOKIE}=${P6_CSRF_TOKEN}`,[ADMIN_CSRF_HEADER]:P6_CSRF_TOKEN,...headers},body:JSON.stringify(input)});
    const snapshot=async()=>JSON.stringify((await store.database.query(`SELECT row_to_json(o) AS order_row,row_to_json(a) AS attempt,
      (SELECT jsonb_agg(e ORDER BY id) FROM order_events e) AS events,(SELECT jsonb_agg(e ORDER BY id) FROM audit_events e) AS audit FROM orders o JOIN payment_attempts a ON a.order_id=o.id`)).rows);
    return {...store,handler,request,snapshot};
  }catch(e){await store.database.close();throw e;}
}

test("matched InstaPay validation has no boolean-only fallback, coercion, normalization or alias ambiguity",()=>{
  assert.deepEqual(parseP6Confirmation(body),{expectedRevision:2,match});
  for(const bad of [{...body,transfer_code:undefined},{...body,amount_piastres:undefined},{...body,external_match_confirmed:false},{...body,transfer_code:" code "},
    {...body,amount_piastres:"350000"},{...body,amount_piastres:350000.5},{...body,amount_piastres:0},{...body,amount_piastres:Number.MAX_SAFE_INTEGER+1},
    {...body,transferCode:code},{...body,extra:true}])assert.throws(()=>parseP6Confirmation(bad));
  assert.deepEqual(parseP6ExternalMatch(match),match);assert.deepEqual(parseP6ExternalMatch({external_match_confirmed:true,transfer_code:code,amount_piastres:350000}),match);
  for(const bad of [{...match,external_match_confirmed:false},{...match,transfer_code:"RF-OTHER"},{...match,amount_piastres:1},{...match,externalMatchConfirmed:undefined},null])assert.throws(()=>parseP6ExternalMatch(bad));
});

test("matched InstaPay protected HTTP rejects missing/wrong/stale code and amount without changing records",async()=>{
  const f=await fixture();try {
    const before=await f.snapshot();
    for(const [input,status] of [[{expected_revision:2,external_match_confirmed:true},400],[{...body,transfer_code:"RF-WRONG-CODE"},422],[{...body,amount_piastres:350001},422],[{...body,amount_piastres:349999},422],[{...body,expected_revision:1},409]] as const) {
      assert.equal((await f.handler(f.request(input))).status,status);assert.equal(await f.snapshot(),before);
    }
    const result=await f.handler(f.request(body));assert.equal(result.status,200);const data=await result.json() as {data:{payment_state:string;revision:number}};assert.deepEqual(data.data,{payment_state:"paid",revision:3});
    const paid=await f.snapshot();assert.equal((await f.handler(f.request(body))).status,422);assert.equal(await f.snapshot(),paid);
    assert.equal((await f.database.query<{status:string}>("SELECT status FROM orders")).rows[0]!.status,"new");
  }finally{await f.database.close();}
});

test("matched InstaPay direct authority requires explicit funds evidence and protected HTTP still authenticates before parsing",async()=>{
  const f=await fixture();try {
    const before=await f.snapshot();
    for(const invalid of [undefined,{...match,externalMatchConfirmed:false},{...match,amountPiastres:"350000"}])await assert.rejects(()=>f.workflow.confirmInstapay(P6_ATTEMPT_ID,2,context,invalid as never),(e:unknown)=>e instanceof P6DomainError&&e.code==="invalid_submission");
    for(const headers of [{"Cf-Access-Jwt-Assertion":""},{[ADMIN_CSRF_HEADER]:"wrong"},{Origin:"https://outsider.synthetic.test"}])assert.ok([401,403].includes((await f.handler(f.request({},headers))).status));
    assert.equal(await f.snapshot(),before);
    await f.database.exec("CREATE FUNCTION matched_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic matched audit fault'; END; $$; CREATE TRIGGER matched_fault BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION matched_fault();");
    assert.equal((await f.handler(f.request(body))).status,500);assert.equal(await f.snapshot(),before);
  }finally{await f.database.close();}
});
