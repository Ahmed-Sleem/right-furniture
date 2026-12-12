/** Central source/build boundary: checkout is browser-safe, unmounted and reuses native IO, not staff/business authority. */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

test("L6 checkout graph excludes staff/server/provider/storage and has no mounted public surface or new dependency", async () => {
  const result = await build({ absWorkingDir: root, entryPoints: ["src/checkout/controller.ts"], bundle: true, write: false, platform: "browser", format: "esm", target: "es2022", metafile: true });
  const allowedWorkflows = new Set(["p4-validation.ts", "p5-validation.ts", "p5-quote-token.ts", "p6-image.ts", "p6-reference.ts", "p6-review.ts", "p6-validation.ts", "l4-instapay-instructions.ts"]);
  for (const input of Object.keys(result.metafile!.inputs)) {
    if (input.startsWith("node_modules/")) { assert.ok(input.startsWith("node_modules/zod/"), input); continue; }
    assert.ok(input.startsWith("src/")); assert.doesNotMatch(input, /(?:admin\/|security\/|adapters\/|persistence\/|repository|composition|config)/u);
    if (input.startsWith("src/workflows/")) assert.ok(allowedWorkflows.has(input.slice("src/workflows/".length)), input);
    const source = read(input);
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|caches\.|console\.|process\.|innerHTML|createObjectURL|readAsDataURL|\bimport\s*\(|\brequire\s*\(/u, input);
    if (input !== "src/browser/http.ts") assert.doesNotMatch(source, /globalThis\.fetch|\bfetch\s*\(/u, input);
  }
  assert.ok(result.metafile!.inputs["src/browser/http.ts"]);
  assert.ok(result.metafile!.inputs["src/workspace/p8-instapay.ts"]);
  assert.ok(result.metafile!.inputs["src/checkout/controller.ts"]);
  assert.ok(result.metafile!.inputs["src/checkout/model.ts"]);
  assert.equal(result.outputFiles.length, 1); assert.ok(Object.values(result.metafile!.outputs).every((out) => out.imports.length === 0));
  for (const file of ["src/adapters/worker.ts", "src/adapters/node.ts", "src/composition.ts", "src/admin/entry.ts", "../../runtime/index.html"]) {
    assert.doesNotMatch(read(file), /CheckoutTransport|CheckoutController|checkout\/(?:transport|controller)/u, "no hidden/default public checkout activation");
  }
  const pkg = JSON.parse(read("package.json")); assert.deepEqual(Object.keys(pkg.dependencies).sort(), ["@remix-run/multipart-parser", "hono", "jose", "pg", "zod"]);
});

test("L6 staff and checkout share one fetch/byte/JSON/abort owner and one canonical proof-body primitive", () => {
  const engine = read("src/browser/http.ts"); const admin = read("src/admin/json-transport.ts"); const checkout = read("src/checkout/transport.ts");
  assert.equal((engine.match(/globalThis\.fetch\(/gu) ?? []).length, 1);
  assert.equal((engine.match(/this\.fetcher\(/gu) ?? []).length, 1);
  assert.equal((engine.match(/new AbortController\(/gu) ?? []).length, 1);
  assert.equal((engine.match(/new TextDecoder\(/gu) ?? []).length, 1);
  assert.equal((engine.match(/JSON\.parse\(/gu) ?? []).length, 1);
  for (const wrapper of [admin, checkout]) {
    for (const name of ["../browser/http.js", "NativeHttpTransport", "boundedJsonBody", "jsonResponseValue", "this.http.perform", "this.http.close"]) assert.ok(wrapper.includes(name), name);
    assert.doesNotMatch(wrapper, /globalThis\.fetch|this\.fetcher|new AbortController|new TextDecoder|JSON\.parse|\.arrayBuffer\(|\.json\(|setTimeout/u);
  }
  for (const name of ["assertP8RelativeApiPath", "requireIdempotencyKey", "isP6OrderReference", "copyP8ProofUploadBody"]) assert.ok(checkout.includes(name), name);
  assert.match(checkout, /new NativeHttpTransport\(options, 1\)/u);
  const model = read("src/workspace/p8-instapay.ts");
  assert.equal((model.match(/new FormData\(/gu) ?? []).length, 1);
  assert.match(model, /proofForm\(active\.proofUpload\.capability, proof, turnstileToken\)/u);
  assert.match(model, /proofForm\(input\.get\("capability"\), input\.get\("proof"\), input\.get\("turnstile_token"\)\)/u);
});


test("L6 controller/projection reuse quote/order/proof and native transport owners without persistence or a shadow flow", () => {
  const controller = read("src/checkout/controller.ts"); const projection = read("src/checkout/model.ts");
  for (const owner of ["CheckoutTransport", "p8PublicRequest", "p8PublicReceipt", "p8ProofUploadRequest", "requireIdempotencyKey", "crypto.randomUUID()", "parseP5QuoteRequest", "parseP5OrderSubmission"]) assert.ok(controller.includes(owner), owner);
  for (const owner of ["parseP5OrderSubmission", "parseP5QuoteRequest", "sameP5CartLines", "p8PublicReceipt", "parseStrictExplicitOffsetTimestamp", "isP8CheckoutPaymentMethod"]) assert.ok(projection.includes(owner), owner);
  for (const source of [controller, projection]) assert.doesNotMatch(source, /P8PublicFlowClient|new FormData|new AbortController|JSON\.parse|new TextDecoder|\.arrayBuffer\(|localStorage|sessionStorage|indexedDB|sendBeacon|setInterval|fetch\(/u);
  const flow = read("src/workspace/p8-public-flow.ts"); assert.match(flow, /!isP8CheckoutPaymentMethod\(submission\.body\.payment_method\)/u);
});
