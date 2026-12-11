import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import ts from "typescript";

const sourceRoot = resolve(import.meta.dirname, "../src");

test("L5 browser runtime import graph excludes server identity/database/provider and persistent browser state", () => {
  const visited = new Set<string>();
  const allowedWorkflows = new Set(["p4-validation.ts", "p5-validation.ts", "p6-review.ts", "p6-validation.ts"]);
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
  visit(join(sourceRoot, "admin/session.ts"));
  assert.ok(visited.has(join(sourceRoot, "admin/json-transport.ts")));
  assert.ok(visited.has(join(sourceRoot, "security/admin-contract.ts")));
  assert.ok(!visited.has(join(sourceRoot, "security/admin-security.ts")));
  // Product mounting/protected assets are a later slice; do not smuggle calls into the Pages shell.
  for (const file of readdirSync(resolve(sourceRoot, "../../../runtime"))) {
    if (/\.(?:html|js)$/u.test(file)) assert.doesNotMatch(readFileSync(resolve(sourceRoot, "../../../runtime", file), "utf8"), /(?:admin\/session|AdminSession|AdminJsonTransport|\/api\/v1\/admin)/u);
  }
});
