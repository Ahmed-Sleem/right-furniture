import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import ts from "typescript";

const sourceRoot = resolve(import.meta.dirname, "../src/parallel/agent-c-discovery");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

test("Agent C production source has no persistent, network, HTML-sink, or top-level mount authority", () => {
  const files = sourceFiles(sourceRoot);
  assert.ok(files.length >= 10);
  for (const path of files) {
    const source = readFileSync(path, "utf8");
    const name = path.slice(sourceRoot.length);
    assert.doesNotMatch(source, /(?:localStorage|sessionStorage|indexedDB|globalThis\.fetch|\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|innerHTML|outerHTML|insertAdjacentHTML)/u, `forbidden browser authority/sink: ${name}`);
    assert.doesNotMatch(source, /(?:\bimport\s*\(|\brequire\s*\()/u, `no hidden dynamic imports: ${name}`);
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    for (const statement of file.statements) {
      if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) {
        if (statement.moduleSpecifier !== undefined) {
          assert.ok(ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text.startsWith("."), `only relative browser-safe imports: ${name}`);
        }
        continue;
      }
      assert.ok(!ts.isExpressionStatement(statement), `no top-level expression side effect: ${name}`);
      if (!ts.isVariableStatement(statement)) continue;
      for (const declaration of statement.declarationList.declarations) {
        if (declaration.initializer === undefined) continue;
        const visit = (node: ts.Node): void => {
          if (ts.isCallExpression(node)) {
            assert.equal(node.expression.getText(file), "Object.freeze", `only inert top-level freezing is allowed: ${name}`);
          }
          ts.forEachChild(node, visit);
        };
        visit(declaration.initializer);
      }
    }
  }
});

test("Agent C presentation CSS is scoped, offline, and token-based", () => {
  const css = readFileSync(join(sourceRoot, "assets/agent-c-discovery.css"), "utf8");
  assert.doesNotMatch(css, /(?:@import|@font-face|url\s*\(|https?:\/\/)/iu);
  assert.doesNotMatch(css, /(?:^|\})\s*(?:body|html|:root)\s*\{/u);
  for (const token of ["--bg", "--g1", "--g2", "--line", "--ink", "--ink2", "--acc", "--tint", "--pad"]) {
    assert.ok(css.includes(`var(${token})`), `existing token ${token}`);
  }
  assert.match(css, /prefers-reduced-motion/u);
});
