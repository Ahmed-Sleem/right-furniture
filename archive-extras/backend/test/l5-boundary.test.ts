import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import ts from "typescript";

const sourceRoot = resolve(import.meta.dirname, "../src");

test("L5 browser runtime import graph excludes server identity/database/provider and persistent browser state", () => {
  const visited = new Set<string>();
  const allowedWorkflows = new Set(["p4-validation.ts", "p5-validation.ts", "p6-review.ts", "p6-validation.ts", "p6-reference.ts", "p6-image.ts", "p5-order-policy.ts", "telegram-handoff-contract.ts", "telegram-receipt-staff-contract.ts"]);
  function visit(path: string): void {
    if (visited.has(path)) return; visited.add(path);
    const name = relative(sourceRoot, path).replaceAll("\\", "/");
    assert.ok(!name.startsWith(".."), "browser graph stays in source root");
    if (name.startsWith("security/")) assert.equal(name, "security/admin-contract.ts", "only shared browser-safe contract, no JWT/JWKS/Access verifier");
    if (name.startsWith("workflows/")) assert.ok(allowedWorkflows.has(name.slice("workflows/".length)), `unexpected workflow runtime import: ${name}`);
    assert.doesNotMatch(name, /(?:persistence|adapters|composition|repositories|repository|config|logging)/u);
    const source = readFileSync(path, "utf8");
    assert.doesNotMatch(source, /(?:console\.|localStorage|sessionStorage|indexedDB|caches\.|process\.|Deno\.|innerHTML|outerHTML|insertAdjacentHTML|sendBeacon|WebSocket|EventSource|Authorization|Bearer\s|Cf-Access-Jwt-Assertion)/u, `no browser authority/persistence/sinks: ${name}`);
    if (name !== "browser/http.ts") assert.doesNotMatch(source, /(?:globalThis\.fetch|\bfetch\s*\()/u, "pure shared modules remain network-free");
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
  visit(join(sourceRoot, "admin/receipt-recovery.ts"));
  assert.doesNotMatch(readFileSync(join(sourceRoot, "admin/entry.ts"), "utf8"), /AdminReceiptRecoveryController|receipt-recovery/u, "staff recovery stays unselected");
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


test("L5 customers share one controller/session/navigation/search and server history bound without extra authority", () => {
  const read = (name: string) => readFileSync(join(sourceRoot, name), "utf8");
  const controller = read("admin/orders-controller.ts");
  assert.match(controller, /adminCustomersPage\(result\.data\)/u); assert.match(controller, /adminCustomerDetail\(result\.data, id\)/u);
  assert.match(controller, /this\.view\.section, limit: ADMIN_RECORD_PAGE_SIZE/u);
  assert.equal((controller.match(/new AdminSession\(/gu) ?? []).length, 1);
  assert.equal((controller.match(/addEventListener\("pagehide"/gu) ?? []).length, 1);
  assert.equal((controller.match(/addEventListener\("visibilitychange"/gu) ?? []).length, 1);
  const view = read("admin/orders-view.ts");
  for (const shared of ["sectionNavigation", "recordSearchForm", "P8_VIEW_LABELS", "P5_CUSTOMER_HISTORY_LIMIT"]) assert.ok(view.includes(shared));
  assert.doesNotMatch(view, /(?:createElement|textElement)\(\s*(?:document,\s*)?"(?:button|table|nav|input)"/u);
  assert.match(read("admin/customers-model.ts"), /normalizeEgyptianMobile\(value\)/u);
  assert.equal((read("workflows/p5-repository.ts").match(/\[id, P5_CUSTOMER_HISTORY_LIMIT\]/gu) ?? []).length, 2);
  assert.ok(!readdirSync(join(sourceRoot, "admin")).includes("customers-controller.ts"), "do not fork shared privacy/session lifecycle");
});


test("L5 analytics shares date validation, integer display and native lifecycle without a chart/data authority fork", () => {
  const read = (file: string) => readFileSync(join(sourceRoot, file), "utf8");
  const model = read("admin/analytics-model.ts");
  assert.match(model, /assertP8CurrentDateRange\(from, to, "order analytics"\)/u);
  assert.match(model, /adminNonnegativeInteger as integer/u); assert.doesNotMatch(model, /Date\.parse|new Date|\.reduce\(/u);
  const view = read("admin/orders-view.ts"); assert.match(view, /P8_CURRENT_DATE_RANGE_MAX_DAYS/u); assert.match(view, /dateRangeForm\(/u);
  assert.match(view, /adminEgp\(data\.requestedTotalPiastres\)/u);
  assert.doesNotMatch(view, /(?:createElement|textElement)\(\s*(?:document,\s*)?"(?:button|table|nav|input|form)"/u);
  const controller = read("admin/orders-controller.ts");
  assert.match(controller, /this\.view\.analytics\(adminOrderAnalytics\(result\.data\)/u);
  assert.equal((controller.match(/new AdminSession\(/gu) ?? []).length, 1);
  assert.ok(!readdirSync(join(sourceRoot, "admin")).includes("analytics-controller.ts"));
});


test("L5 InstaPay native reads share P6 exact filters/cursors/time/limits and omit private storage/local payment authority", () => {
  const read = (file: string) => readFileSync(join(sourceRoot, file), "utf8");
  const model = read("admin/instapay-model.ts");
  for (const shared of ["parseP6ReviewInput", "decodeP6ReviewCursor", "isP6ReviewCode", "isP6ReviewTimestamp", "ADMIN_RECORD_PAGE_SIZE", "adminNonnegativeInteger", "adminRecordId", "summarySchema"]) assert.ok(model.includes(shared));
  assert.match(model, /\.refine\(isP6ReviewTimestamp\)/u);
  assert.doesNotMatch(model, /proof_path:|object_key:|p6ReviewEligibility|new Date|\.trim\(|\.normalize\(/u);
  const view = read("admin/orders-view.ts");
  for (const shared of ["P6_REVIEW_CODE_MAX", "P6_REVIEW_STATES", "recordSearchForm", "tableElement", "p8PaymentStatusLabel", "adminEgp"]) assert.ok(view.includes(shared));
  assert.doesNotMatch(view, /createObjectURL|\/proof|createElement\("(?:select|form|input|button|table)"/u);
  assert.match(read("admin/theme.css"), /input, select, textarea, button/u);
  const controller = read("admin/orders-controller.ts");
  assert.match(controller, /adminInstapayPage\(result\.data, result\.nextCursor/u);
  assert.match(controller, /adminInstapayAttempt\(result\.data, id, this\.receiptProfile\)/u);
  assert.match(controller, /adminInstapayPage\([^\n]*this\.receiptProfile\)/u);
  assert.equal((controller.match(/new AdminSession\(/gu) ?? []).length, 1);
  assert.ok(!readdirSync(join(sourceRoot, "admin")).includes("instapay-controller.ts"));
});


test("L5 proof viewing shares request, byte/image/session authority and confines temporary URLs and image CSP", () => {
  const read = (file: string) => readFileSync(join(sourceRoot, file), "utf8");
  const transport = read("admin/json-transport.ts");
  for (const shared of ["p8AdminPrivateProofRequest", "isP6ProofMediaType(mediaType)", "P6_MAX_PROOF_BYTES", "validateSingleP6ProofImage([bytes])", "NativeHttpTransport", "boundedBytes(response, signal, P6_MAX_PROOF_BYTES)"]) assert.ok(transport.includes(shared));
  const http = read("browser/http.ts");
  assert.equal((http.match(/this\.fetcher\(/gu) ?? []).length, 1); assert.equal((http.match(/new AbortController\(/gu) ?? []).length, 1);
  assert.doesNotMatch(transport, /globalThis\.fetch|this\.fetcher|new AbortController/u);
  assert.doesNotMatch(transport, /createObjectURL|readAsDataURL|arrayBuffer\(\)/u);
  assert.match(read("workspace/p8-admin-client.ts"), /P6_PROOF_MEDIA_TYPES\.join/u);
  assert.match(read("workflows/p6-repository.ts"), /isP6ProofMediaType\(metadata\.mediaType\)/u);
  assert.match(read("adapters/worker-production.ts"), /isP6ProofMediaType\(object\.httpMetadata\?\.contentType\)/u);
  const session = read("admin/session.ts"); assert.match(session, /this\.request\(\(transport\) => transport\.readProof\(attemptId\)\)/u);
  const controller = read("admin/orders-controller.ts"); assert.equal((controller.match(/createObjectURL\(/gu) ?? []).length, 1); assert.equal((controller.match(/revokeObjectURL\(/gu) ?? []).length, 1);
  const dom = read("admin/dom.ts"); assert.match(dom, /image\.alt = alt/u); assert.match(dom, /if \(image\.isConnected\) failed\(\)/u);
  assert.match(read("admin/orders-view.ts"), /privateProofImage\(document, proofUrl/u);
  const theme = read("admin/theme.css"); assert.match(theme, /img \{ max-inline-size: var\(--rf-fluid\); block-size: auto; \}/u);
  const policy = read("security/admin-headers.ts"); assert.match(policy, /img-src blob:;/u); assert.doesNotMatch(policy, /img-src (?:'self'|data:|https:|\*)/u);
});


test("L5 decisions reuse protected command, form, validation and state owners without a second controller or business rule", () => {
  const read = (file: string) => readFileSync(join(sourceRoot, file), "utf8");
  const model = read("admin/instapay-model.ts");
  for (const shared of ["parseP6Confirmation", "parseP6Rejection", "assertP8ExpectedRevision"]) assert.ok(model.includes(shared));
  assert.match(model, /can_confirm: z\.boolean\(\), can_reject: z\.boolean\(\)/u);
  assert.doesNotMatch(model, /p6ReviewEligibility|awaiting_manual_check.*&&|safePlainText|normalizeBoundedPlainText/u);
  const view = read("admin/orders-view.ts");
  for (const shared of ["P6_REJECTION_REASON_MAX", "P8_INSTAPAY_ACTION_LABELS", "confirmedActionForm", "confirmationLabel", "cancelLabel"]) assert.ok(view.includes(shared));
  assert.doesNotMatch(view, /createElement\("(?:form|textarea|input|button)"|maxLength: 500/u);
  const controller = read("admin/orders-controller.ts");
  assert.equal((controller.match(/this\.session\.command\(/gu) ?? []).length, 1);
  assert.match(controller, /adminInstapayCommand\(attempt, kind, value, confirmed\)/u);
  assert.match(read("workspace/p8-admin-client.ts"), /parseP6Rejection\(\{ expected_revision: revision, rejection_reason: command\.reason \}\)/u);
  assert.match(read("workflows/p6-validation.ts"), /parsed\.rejection_reason, 1, P6_REJECTION_REASON_MAX/u);
  const dom = read("admin/dom.ts"); assert.match(dom, /options\.confirmationLabel \?\?/u); assert.match(dom, /options\.cancelLabel \?\?/u);
  assert.ok(!readdirSync(join(sourceRoot, "admin")).includes("instapay-controller.ts"));
});


test("L5 browser evidence stays real, reproducible and development-only within the central runner", () => {
  const read = (file: string) => readFileSync(resolve(sourceRoot, "..", file), "utf8");
  const pkg = JSON.parse(read("package.json"));
  for (const [name, version] of [["playwright-core", "1.65.0"], ["@sparticuz/chromium", "158.0.1"]]) {
    assert.equal(pkg.devDependencies[name!], version); assert.equal(pkg.dependencies[name!], undefined);
  }
  assert.match(pkg.scripts.test, /test\/\*\.test\.ts/u); assert.match(pkg.scripts["test:browser"], /test\/l5-browser\.test\.ts/u);
  for (const path of ts.sys.readDirectory(sourceRoot, [".ts"])) assert.doesNotMatch(readFileSync(path, "utf8"), /playwright|@sparticuz\/chromium/u, "browser tooling never enters product source");
  const fixture = read("test/support/l5-browser-fixture.ts");
  for (const shared of ["buildAdminSite", "createL4HttpFixture", "createSyntheticAccessFixture", "createNodeApplicationHandler", "createNativeHttpsBrowserFixture"]) assert.ok(fixture.includes(shared), shared);
  const native = read("test/support/native-https-browser.ts");
  for (const shared of ["createServer", 'server.listen(0, "0.0.0.0")', "Browser.getBrowserCommandLine"]) assert.ok(native.includes(shared), shared);
  assert.doesNotMatch(native + fixture, /args:\s*chromium\.args|bypassCSP:\s*true|skip\(/u);
  const tests = read("test/l5-browser.test.ts"); assert.doesNotMatch(tests, /(?:page|context)\.(?:route|setContent)|dispatchEvent|test\.skip/u);
  assert.match(tests, /keyboard\.press\("Tab"\)/u); assert.match(tests, /image\.naturalWidth === 2/u);
});
