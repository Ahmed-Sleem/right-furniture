import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import ts from "typescript";

const sourceRoot = resolve(import.meta.dirname, "../src");

test("L5 browser runtime import graph excludes server identity/database/provider and persistent browser state", () => {
  const visited = new Set<string>();
  const allowedWorkflows = new Set(["p4-validation.ts", "p5-validation.ts", "p6-review.ts", "p6-validation.ts", "p6-reference.ts", "p5-order-policy.ts"]);
  function visit(path: string): void {
    if (visited.has(path)) return; visited.add(path);
    const name = relative(sourceRoot, path).replaceAll("\\", "/");
    assert.ok(!name.startsWith(".."), "browser graph stays in source root");
    if (name.startsWith("security/")) assert.equal(name, "security/admin-contract.ts", "only shared browser-safe contract, no JWT/JWKS/Access verifier");
    if (name.startsWith("workflows/")) assert.ok(allowedWorkflows.has(name.slice("workflows/".length)), `unexpected workflow runtime import: ${name}`);
    assert.doesNotMatch(name, /(?:persistence|adapters|composition|repositories|repository|config|logging)/u);
    const source = readFileSync(path, "utf8");
    assert.doesNotMatch(source, /(?:console\.|localStorage|sessionStorage|indexedDB|caches\.|process\.|Deno\.|innerHTML|outerHTML|insertAdjacentHTML|sendBeacon|WebSocket|EventSource|Authorization|Bearer\s|Cf-Access-Jwt-Assertion)/u, `no browser authority/persistence/sinks: ${name}`);
    if (!name.startsWith("admin/")) assert.doesNotMatch(source, /(?:globalThis\.fetch|\bfetch\s*\()/u, "pure shared modules remain network-free");
    const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
    const file = ts.createSourceFile(name, js, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
    for (const statement of file.statements) {
      if ((!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) || !statement.moduleSpecifier) continue;
      const specifier = (statement.moduleSpecifier as ts.StringLiteral).text;
      if (!specifier.startsWith(".")) { assert.equal(specifier, "zod", "only preexisting pure validation dependency may enter this graph"); continue; }
      visit(resolve(dirname(path), specifier.replace(/\.js$/u, ".ts")));
    }
    assert.doesNotMatch(js, /(?:\bimport\s*\(|\brequire\s*\()/u, "no hidden dynamic runtime imports");
  }
  visit(join(sourceRoot, "admin/entry.ts"));
  assert.ok(visited.has(join(sourceRoot, "admin/orders-view.ts")));
  assert.ok(visited.has(join(sourceRoot, "workspace/p8-presentation.ts")));
  assert.ok(visited.has(join(sourceRoot, "admin/json-transport.ts")));
  assert.ok(visited.has(join(sourceRoot, "security/admin-contract.ts")));
  assert.ok(!visited.has(join(sourceRoot, "security/admin-security.ts")));
  // Product mounting/protected assets are a later slice; do not smuggle calls into the Pages shell.
  for (const file of readdirSync(resolve(sourceRoot, "../../../runtime"))) {
    if (/\.(?:html|js)$/u.test(file)) assert.doesNotMatch(readFileSync(resolve(sourceRoot, "../../../runtime", file), "utf8"), /(?:admin\/session|AdminSession|AdminJsonTransport|\/api\/v1\/admin)/u);
  }
});


test("L5 shared view labels and DOM testing dependencies stay centralized and outside production", () => {
  for (const file of ["admin/orders-view.ts", "workspace/p8-workspace.ts"]) {
    const source = readFileSync(join(sourceRoot, file), "utf8");
    assert.match(source, /P8_VIEW_LABELS[.[]/u, "one view label authority");
    assert.match(source, /P8_STATE_MESSAGES[[]/u, "one state message authority");
    assert.match(source, /p8PaymentStatusLabel\(/u, "one payment presentation authority");
    assert.doesNotMatch(source, /const (?:VIEW_LABELS|messages|labels|PAYMENT_LABELS)\s*[:=]/u, "no private presentation map forks");
  }
  assert.doesNotMatch(readFileSync(join(sourceRoot, "admin/orders-view.ts"), "utf8"), /(?:createElement|textElement)\(\s*(?:document,\s*)?"(?:button|table)"/u, "buttons/tables use shared native primitives");
  const pkg = JSON.parse(readFileSync(resolve(sourceRoot, "../package.json"), "utf8")) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
  assert.equal(pkg.dependencies.jsdom, undefined);
  assert.equal(pkg.dependencies["@types/jsdom"], undefined);
  assert.equal(pkg.devDependencies.jsdom, "26.1.0");
});


test("L5 order operations reuse one policy, command schema, presentation and native confirmation primitive", () => {
  const read = (file: string) => readFileSync(join(sourceRoot, file), "utf8");
  const repository = read("workflows/p5-repository.ts");
  assert.match(repository, /p5AllowedOrderActions\(asOrderSummary\(row\)\)/u);
  assert.match(repository, /isP5OrderActionAllowed\(current, action\)/u);
  assert.match(repository, /isP5OrderActionAllowed\(current, "cod_confirm_collected"\)/u);
  assert.doesNotMatch(repository, /current\.paymentMethod\s*!==?\s*"cod"/u, "paid-before-work is not forked outside shared policy");
  const model = read("admin/order-detail-model.ts");
  assert.match(model, /parseP5ExpectedRevision\(/u); assert.match(model, /P5_ORDER_HISTORY_LIMIT/u); assert.match(model, /P5_CART_LINE_LIMIT/u);
  const view = read("admin/orders-view.ts");
  for (const shared of ["P8_ORDER_ACTION_LABELS", "P5_STAFF_NOTE_MAX", "P5_CANCELLATION_REASON_MAX", "confirmedActionForm"]) assert.ok(view.includes(shared));
  assert.doesNotMatch(view, /document\.createElement\("(?:textarea|table|button)"\)/u);
  assert.doesNotMatch(view, /(?:paymentMethod\s*===|paymentState\s*===|status\s*===\s*"(?:new|contacted|confirmed)")/u, "no second UI eligibility policy");
});
