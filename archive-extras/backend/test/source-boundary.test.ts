import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const { publicDocument } = createRequire(import.meta.url)("../../development/tests/support/public-document.js") as { publicDocument: (page?: string) => string };

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = path.resolve(backendRoot, "..", "..");
const sourceRoot = path.join(backendRoot, "src");
const runtimeRoot = path.join(repositoryRoot, "runtime");

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(entryPath) : [entryPath];
  }));
  return nested.flat();
}

test("P1–P8 source remains secret-free while L1 stays capability-gated and L2 configuration remains explicit and disabled", async () => {
  const files = await sourceFiles(sourceRoot);
  const source = (await Promise.all(files.map((file) => readFile(file, "utf8")))).join("\n");
  const l4ReceiptSource = await readFile(path.join(sourceRoot, "workflows/l4-instapay-receipt.ts"), "utf8");
  const p5PublicSource = await readFile(path.join(sourceRoot, "workflows/p5-public.ts"), "utf8");
  const l4Source = await readFile(path.join(sourceRoot, "workflows/l4-transfer-code.ts"), "utf8");
  const l3Source = await readFile(path.join(sourceRoot, "workflows/l3-catalog.ts"), "utf8");
  const p5Source = (await Promise.all(files.filter((file) => file.includes(`${path.sep}p5-`)).map(async (file) => await readFile(file, "utf8")))).join("\n");
  const p6PrivateSource = (await Promise.all(files.filter((file) => file.includes(`${path.sep}p6-`) && !file.endsWith("p6-public.ts")).map(async (file) => await readFile(file, "utf8")))).join("\n");
  const receiptMultipartSource = await readFile(path.join(sourceRoot, "workflows/receipt-multipart.ts"), "utf8");
  const telegramReceiptHttpSource = await readFile(path.join(sourceRoot, "workflows/telegram-receipt-http.ts"), "utf8");
  const telegramReceiptSource = await readFile(path.join(sourceRoot, "notifications/telegram-receipt.ts"), "utf8");
  const p6ReviewSource = await readFile(path.join(sourceRoot, "workflows/p6-review.ts"), "utf8");
  const p6RepositorySource = await readFile(path.join(sourceRoot, "workflows/p6-repository.ts"), "utf8");
  const p6AdminSource = await readFile(path.join(sourceRoot, "workflows/p6-admin.ts"), "utf8");
  const p6PublicSource = await readFile(path.join(sourceRoot, "workflows/p6-public.ts"), "utf8");
  const p7Source = (await Promise.all(files.filter((file) => file.includes(`${path.sep}p7-`)).map(async (file) => await readFile(file, "utf8")))).join("\n");
  const p8Source = (await Promise.all(files.filter((file) => file.includes(`${path.sep}workspace${path.sep}p8-`)).map(async (file) => await readFile(file, "utf8")))).join("\n");
  const appSource = await readFile(path.join(sourceRoot, "app.ts"), "utf8");
  const compositionSource = await readFile(path.join(sourceRoot, "composition.ts"), "utf8");
  const workerSource = await readFile(path.join(sourceRoot, "adapters/worker.ts"), "utf8");
  const workerProductionAdapterSource = await readFile(path.join(sourceRoot, "adapters/worker-production.ts"), "utf8");
  const workerConfigurationSource = await readFile(path.join(sourceRoot, "worker-configuration.ts"), "utf8");
  const adminLoggingSource = await readFile(path.join(sourceRoot, "security/admin-logging.ts"), "utf8");
  const accessSource = await readFile(path.join(sourceRoot, "security/admin-security.ts"), "utf8");
  const dashboardSource = await readFile(path.join(runtimeRoot, "dashboard.html"), "utf8");
  const publicRuntimeSource = ["index.html", "checkout.html", "dashboard.html"].map((file) => publicDocument(file)).join("\n");

  assert.equal(files.some((file) => file.endsWith("adapters/node.ts")), true);
  assert.equal(files.some((file) => file.endsWith("adapters/worker.ts")), true);
  assert.equal(files.some((file) => file.endsWith("persistence/migrations.ts")), true);
  assert.equal(files.some((file) => file.endsWith("security/admin-shell.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p4-public.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p4-admin.ts")), true);
  assert.equal(files.some((file) => file.endsWith("adapters/p4-worker.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p5-public.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p5-admin.ts")), true);
  assert.equal(files.some((file) => file.endsWith("adapters/p5-worker.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p6-workflow.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p6-admin.ts")), true);
  assert.equal(files.some((file) => file.endsWith("adapters/p6-worker.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p7-workflow.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workflows/p7-webhook.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workspace/p8-contract.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workspace/p8-admin-client.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workspace/p8-public-flow.ts")), true);
  assert.equal(files.some((file) => file.endsWith("workspace/p8-workspace.ts")), true);
  assert.doesNotMatch(appSource, /app\.(?:post|put|patch|delete)\s*\(/i);
  assert.doesNotMatch(appSource, /p[456]-|consultations|newsletter-subscribers|checkout\/quote|api\/v1\/public\/orders|instapay/i, "P4/P5/P6 must remain out of the P1 public foundation app");
  assert.doesNotMatch(source, /(?:DATABASE_URL|PAYMOB_API_KEY|PAYMOB_HMAC|R2_ACCESS_KEY|R2_SECRET_KEY)/);
  assert.doesNotMatch(source, /@electric-sql\/pglite/, "PGlite must remain test-only, never backend runtime source");
  assert.match(accessSource, /createRemoteJWKSet/);
  assert.match(accessSource, /Cf-Access-Jwt-Assertion/);
  assert.match(workerSource, /createApplicationRequestHandler/, "the default Worker must use the one L1 composition root");
  assert.doesNotMatch(workerSource, /worker-configuration|createDisabledWorkerApplicationConfiguration/i, "L2 configuration must not silently alter the default Worker activation path");
  assert.doesNotMatch(workerSource, /createP[456](?:Public|Admin)RequestHandler|createAdminShellRequestHandler/i, "the Worker adapter may not silently construct a business handler outside the injected composition root");
  assert.match(workerConfigurationSource, /WORKER_APPLICATION_CONFIG_KEYS/, "L2 must keep its explicit configuration-key authority in one source module");
  assert.match(workerConfigurationSource, /assertWorkerApplicationBindingsAreDisabled/, "L2 must reject injected privileged bindings while every feature remains disabled");
  assert.doesNotMatch(workerConfigurationSource, /(?:process\.env|Deno\.env|persistence\/migrations|createP[456](?:Public|Admin)RequestHandler|createAdminShellRequestHandler)/iu, "L2 configuration must be explicit and must not construct handlers, import migrations, or read ambient configuration");
  assert.doesNotMatch(workerConfigurationSource, /(?:listObjects|presign|publicUrl|S3Client|PAYMOB_(?:API|HMAC|SECRET|KEY)|card_number|\bcvv\b|\bcvc\b)/iu, "L2 configuration must not add object listing/presigning, provider transport, or card handling");
  assert.match(workerProductionAdapterSource, /createHyperdrivePgDatabaseAdapter/);
  assert.match(workerProductionAdapterSource, /createR2PrivateObjectStore/);
  assert.match(workerProductionAdapterSource, /createTurnstileSiteverifyAdapter/);
  assert.match(workerProductionAdapterSource, /createWorkerStaticAssetRequestHandler/);
  assert.doesNotMatch(workerProductionAdapterSource, /(?:process\.env|Deno\.env|persistence\/migrations|listObjects|presign|publicUrl|S3Client|PAYMOB_(?:API|HMAC|SECRET|KEY)|card_number|\bcvv\b|\bcvc\b|console\.)/iu, "L2 adapters must receive explicit bindings, avoid browser/object-provider shortcuts, and not log secrets");
  assert.match(adminLoggingSource, /createSafeAdminAuditLogRecord/);
  assert.match(adminLoggingSource, /SafeAdminLogSink/);
  assert.doesNotMatch(adminLoggingSource, /(?:console\.|process\.env|Deno\.env|connectionString|PAYMOB_(?:API|HMAC|SECRET|KEY))/iu, "L2 logging must have an injected safe-record-only sink and never read/log ambient configuration, connection details, or provider secrets");
  assert.doesNotMatch(l4ReceiptSource, /(?:console\.|fetch\(|process\.env|Deno\.env|localStorage|sessionStorage|presign|publicUrl|R2Bucket|S3Client|prepareCapability\()/u, "L4 receipt must reuse initial claims/signing without legacy reissue, transport, storage or ambient secrets");
  assert.doesNotMatch(p5PublicSource, /\.\.\.receipt\b/u, "L4 HTTP must never spread a library receipt");
  assert.match(p5PublicSource, /return createP5PublicRoutes\(configInput, dependencies, "private-proof"\)/u, "default P5 factory must retain the private-proof profile");
  assert.match(p5PublicSource, /\(profile === "telegram" \|\| proofHandler !== undefined\) && receipt\.instapay !== undefined/u, "continuation requires explicit Telegram selection or complete injected private-proof handler");
  assert.match(p5PublicSource, /"instapayProof" in dependencies \|\| dependencies\.repository\.hasInstapayReceiptService\?\.\(\) !== true/u, "explicit Telegram selection must refuse mixed file bundles and missing initial capability service");
  assert.match(p5PublicSource, /projectL4InstapayContinuation\(receipt\.instapay\)/u, "L4 continuation must use its explicit allowlist");
  assert.match(p5PublicSource, /hasInstapayReceiptService/u);
  assert.doesNotMatch(p5PublicSource, /(?:submitProof\(|MultipartParser|arrayBuffer\(|formData\()/u, "P5 delegates upload parsing/storage authority, never forks P6");
  assert.doesNotMatch(workerSource + compositionSource, /L4InstapayReceiptService|instapayReceipts/u, "L4 continuation remains explicitly fixture-injected, never enabled in default composition");
  assert.match(l4Source, /crypto\.getRandomValues/);
  assert.match(l4Source, /ON CONFLICT \(manual_reference\) DO NOTHING/);
  assert.doesNotMatch(l4Source, /(?:Math\.random|console\.|fetch\(|process\.env|Deno\.env|capability|publicUrl|presign|R2Bucket|S3Client)/u, "L4 code allocation must remain entropy-backed, internal, secret/log/provider/storage-free");
  assert.doesNotMatch(l3Source, /(?:runtime\/|product-catalog\.js|fetch\(|process\.env|Deno\.env|createP5PublicRequestHandler)/iu, "L3 catalogue must not read browser display data, ambient inputs, or mount a handler");
  assert.doesNotMatch(workerSource + compositionSource, /l3-catalog/iu, "L3 candidate must not silently become default or production composition input");
  assert.match(compositionSource, /ApplicationCompositionDependencies/, "L1 composition must require typed injected dependencies");
  assert.match(compositionSource, /assertApplicationRouteAuthority/, "L1 composition must fail fast for route authority collisions");
  assert.match(compositionSource, /createP4PublicRequestHandler/);
  assert.match(compositionSource, /createP5PublicRequestHandler/);
  assert.match(compositionSource, /createP6AdminRequestHandler/);
  assert.doesNotMatch(compositionSource, /(?:process\.env|Deno\.env|R2Bucket|S3Client|PAYMOB_|card_number|\bcvv\b|\bcvc\b)/iu, "L1 composition must not add real bindings, secrets, object storage, or card handling");
  assert.doesNotMatch(p5Source, /(?:fetch\([^)]*paymob|paymob.*fetch\(|siteverify|campaign|newsletter-subscribers\/send|instapay-proof)/iu, "P5 must not add provider, campaign, or proof implementation routes");
  assert.doesNotMatch(p6PrivateSource, /(?:api\/v1\/public|presign|listObjects|publicUrl|R2Bucket|S3Client|PAYMOB|fetch\()/iu, "P6 domain/protected code stays private-store/provider-free, with HTTP upload isolated");
  assert.doesNotMatch(p6PublicSource, /(?:presign|listObjects|publicUrl|R2Bucket|S3Client|PAYMOB|process\.env|console\.|(?<!\.)\bfetch\s*\(|objects\.(?:put|get|delete)|prepareCapability\(|issueUploadCapability\()/iu, "P6 HTTP must not access providers/storage directly, log sensitive material or renew claims");
  assert.match(p6RepositorySource, /p6ReviewEligibility\(row\.state/u, "review projection must use shared domain eligibility");
  assert.match(p6RepositorySource, /const eligibility = reviewSummary\(attempt\)/u, "review mutation must reuse the same evidence and eligibility projection as list/detail");
  assert.doesNotMatch(telegramReceiptSource, /p6-image|p6-store|process\.env|Deno\.env|console\.|objects\.(?:put|get|delete)/u, "Telegram receipt domain must not own image inspection, binary storage, ambient secrets or logging");
  assert.match(telegramReceiptSource, /await claimIdempotency\(this\.database/u, "Telegram receipt must reuse shared idempotency authority");
  assert.match(telegramReceiptSource, /deliverTelegramPart\(this\.ledger/u, "Telegram receipt must reuse the fenced shared sender, not fork it");
  assert.doesNotMatch(workerSource + compositionSource, /telegram-receipt|instapayReceiptDelivery|createTelegramReceiptRequestHandler/u, "Telegram receipt source must not silently activate the default composition");
  assert.match(telegramReceiptHttpSource, /readProofForm\(request, boundary, signal/u, "Telegram HTTP must reuse bounded receipt framing");
  assert.match(telegramReceiptHttpSource, /withinReceiptLifetime\(request.signal/u, "Telegram HTTP must bound the entire operation");
  assert.match(telegramReceiptHttpSource, /relayTelegramReceipt\(workflow/u, "Telegram HTTP must reuse the finite shared relay");
  assert.doesNotMatch(telegramReceiptHttpSource, /prepareCapability|issueUploadCapability|validateSingleP6ProofImage|objects\.(?:put|get|delete)|api\.telegram|process\.env|console\./u);
  assert.match(p6AdminSource, /const project = profile === "telegram" \? projectP6NoFileReview : projectP6Review/u, "profile selection must use only the two shared explicit projections");
  assert.match(p6AdminSource, /page\.items\.map\(item => project\(item\)\)/u, "queue must use the selected shared explicit payment projection");
  assert.match(p6AdminSource, /\.\.\.project\(detail\)/u, "detail must use the same selected payment projection");
  assert.doesNotMatch(p6AdminSource + p6ReviewSource, /(?:objects\.(?:get|put|delete)|object_key|checksum_sha256|contact_snapshot|delivery_snapshot|console\.|process\.env|Deno\.env)/u, "protected review HTTP/query code must not own storage, contact snapshots or logging");
  assert.match(p6PublicSource, /readProofForm\(request, boundary\)/u, "legacy P6 must also reuse the single receipt framing owner");
  assert.doesNotMatch(p6PublicSource, /new MultipartParser/u, "legacy P6 must not retain a fork of the shared framing parser");
  assert.match(receiptMultipartSource, /@remix-run\/multipart-parser/u);
  assert.match(receiptMultipartSource, /parser\.finish\(\)/u);
  assert.match(receiptMultipartSource, /maxParts: withFile \? 3 : 2/u);
  assert.match(receiptMultipartSource, /maxHeaderSize: 1024/u);
  assert.match(receiptMultipartSource, /reader\.cancel\(\)/u);
  assert.match(receiptMultipartSource, /let block = new Uint8Array\(16 \* 1024\)/u, "transport fragments must be coalesced into bounded parser blocks");
  assert.doesNotMatch(receiptMultipartSource, /parser\.write\(next\.value\)/u, "do not let one-byte transport fragments multiply retained parser objects");
  assert.doesNotMatch(p7Source, /(?:fetch\(|PAYMOB_(?:API|HMAC|SECRET|KEY)|process\.env|Deno\.env|S3Client|R2Bucket|card_number|cvv|cvc)/iu, "P7 must have injected provider fixtures only, no secret source, network client, storage, or card-field handling");
  assert.match(p7Source, /crypto\.subtle/iu, "P7 callback fixture verifier must use Web Crypto rather than a raw-body shortcut");
  assert.doesNotMatch(p8Source, /(?:fetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|process\.env|Deno\.env|PAYMOB_|EASYKASH|card_number|\bcvv\b|\bcvc\b)/iu, "P8 must use injected same-origin contracts only, with no runtime wiring, browser persistence, provider/client secret, or card-field handling");
  assert.match(p8Source, /!isP6OrderReference\(reference\)/u, "P8 proof reference must reuse the issuer/upload rule");
  assert.match(p8Source, /parseP6ReviewInput\(raw\)/u, "P8 review queries must reuse P6 validation");
  assert.match(p8Source, /parseP6Confirmation\(body\)/u, "P8 confirmation must reuse explicit-match validation");
  assert.match(p8Source, /body\.append\("proof", proof\.slice\(0, proof\.size, "application\/octet-stream"\), "proof"\)/u, "P8 multipart must use a fixed generic filename");
  assert.doesNotMatch(p8Source, /(?:issueUploadCapability|prepareCapability|P6ProofCapabilityService|P6ProofRepository|P5OrderRepository|crypto\.subtle)/u, "P8 cannot import or recreate signing/storage/repository authority");
  assert.match(dashboardSource, /Staff workspace/iu, "the public dashboard must be a zero-record staff-workspace shell, never the P8 workspace");
  assert.match(dashboardSource, /Secure connection required/iu, "the public dashboard must disclose that protected access is still unavailable");
  assert.match(dashboardSource, /No records are displayed or stored in this page\./u, "the public dashboard must not present browser-only records as operational data");
  assert.doesNotMatch(dashboardSource, /(?:demo|preview|sample|const PRODUCTS|const ORDERS|const CUSTOMERS|const CONSULTATIONS|API\.|localStorage|sessionStorage)/iu, "the old public mock/dashboard implementation must stay removed");
  assert.match(publicRuntimeSource, /id="rfConsultationCall" href="tel:\+201222290290"/u, "the static public Custom surface must offer a direct phone conversation without collecting a request");
  assert.doesNotMatch(publicRuntimeSource, /RF_CUSTOM_CONSULTATION_ENDPOINT|submitCustomConsultation|rfConsultationForm/iu, "the static public Custom surface must not retain an unmounted request endpoint or data-collection form");
  assert.doesNotMatch(publicRuntimeSource, /\/api\/v1\//u, "P8 must not wire the static public runtime to any API path");
  assert.match(source, /RF_ENABLE_PUBLIC_WRITES/);
  assert.match(source, /RF_PAYMOB_MODE/);
});


test("enabled Worker composition reuses only the real shared owners and stays outside default/browser/migration activation", async () => {
  const bound = await readFile(path.join(sourceRoot, "adapters/worker-application.ts"), "utf8");
  const worker = await readFile(path.join(sourceRoot, "adapters/worker.ts"), "utf8");
  for (const owner of ["createApplicationRequestHandler", "createHyperdrivePgRequestSession", "createR2PrivateObjectStore", "createTurnstileSiteverifyAdapter", "createAccessAssertionVerifier", "SignedP5QuoteTokens", "L4InstapayReceiptService", "P6ProofCapabilityService", "P6ProofWorkflow", "publicCheckoutConfig", "P4_PUBLIC_ROUTE_MANIFEST", "P5_PUBLIC_ROUTE_MANIFEST"]) assert.ok(bound.includes(owner), owner);
  assert.doesNotMatch(bound, /(?:process\.env|Deno\.env|console\.|persistence\/migrations|@electric-sql|createSynthetic|TEST_FOUNDATION_CONFIG|new Hono|createP[456](?:Public|Admin)RequestHandler|assertionVerifier\?:|readonly now\?:)/u);
  assert.doesNotMatch(worker, /worker-application|createBoundWorkerApplication|validateEnabledWorkerApplicationConfig/u);
});

test("Worker I/O reuses the bounded byte owner and central build retains the asset preflight", async () => {
  const adapter = await readFile(path.join(sourceRoot, "adapters/worker-production.ts"), "utf8");
  const pkg = JSON.parse(await readFile(path.join(sourceRoot, "../package.json"), "utf8")) as { scripts: { build: string } };
  assert.match(adapter, /import \{ boundedBytes, cancelHttpResponse \} from "\.\.\/browser\/http\.js"/u);
  assert.doesNotMatch(adapter, /\.arrayBuffer\(|response\.json\(|console\.|process\.env/u);
  assert.match(pkg.scripts.build, /(?:^| && )tsx scripts\/verify-worker-assets\.ts && tsx scripts\/build-worker\.ts$/u);
});

test("packaged Worker preserves one real root, inactive default and dry-run-only build boundary", async () => {
  const packaged = await readFile(path.join(sourceRoot, "adapters/worker-package.ts"), "utf8");
  const worker = await readFile(path.join(sourceRoot, "adapters/worker.ts"), "utf8");
  const builder = await readFile(path.join(sourceRoot, "../scripts/build-worker.ts"), "utf8");
  assert.match(packaged, /createBoundWorkerApplication\(/u);
  assert.match(packaged, /publicCheckoutMetadata\(/u);
  assert.match(packaged, /workerAssetSha256\(/u);
  assert.doesNotMatch(packaged, /new Hono|process\.env|synthetic|X-Test-|TEST_|pgClients|accessKeyResolver|readonly now/u);
  assert.doesNotMatch(worker, /worker-package|createPackagedWorker/u);
  assert.match(builder, /"deploy", "--dry-run"/u);
  assert.match(builder, /inspectWorkerAssets\(publicRoot\)/u);
  assert.match(builder, /workerAssetSha256\(/u);
});

test("packaged browser rehearsal executes unchanged artifact/native boundaries in central verification only", async () => {
  const read = (name: string) => readFile(path.join(sourceRoot, "..", name), "utf8");
  const pkg = JSON.parse(await read("package.json"));
  assert.equal(pkg.devDependencies["@electric-sql/pglite-socket"], "0.3.1");
  assert.equal(pkg.dependencies["@electric-sql/pglite-socket"], undefined);
  assert.equal(pkg.scripts["test:package-browser"], "tsx --test test/worker-package.browser.ts");
  assert.match(await read("../development/scripts/verify_project.py"), /"run", "test:package-browser"/u);
  const fixture = await read("test/support/worker-package-fixture.ts");
  for (const owner of ["createMigratedSyntheticDatabase", "PGLiteSocketServer", "createSyntheticAccessFixture", "convertV4MiniflareOptions", "readFile(built.scriptPath", "hyperdrives:", "r2Buckets:"]) assert.ok(fixture.includes(owner), owner);
  assert.doesNotMatch(fixture, /createBoundWorkerApplication|createApplicationRequestHandler|pgClients:|accessKeyResolver:|\.replace\(|writeFile\(/u);
  const native = await read("test/support/native-https-browser.ts");
  const old = await read("test/support/l5-browser-fixture.ts");
  assert.match(old, /createNativeHttpsBrowserFixture\(/u);
  assert.doesNotMatch(old, /playwright\.launch|createServer\(|Browser\.getBrowserCommandLine/u);
  assert.match(native, /headers\.delete\("Cf-Access-Jwt-Assertion"\)/u);
  assert.match(native, /headers\.get\("Host"\) === options\.adminHost && controls\.assertion/u);
  const journey = await read("test/worker-package.browser.ts");
  assert.equal((journey.match(/\.route\(/gu) ?? []).length, 1);
  assert.match(journey, /\.route\("https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js\?render=explicit"/u);
  assert.doesNotMatch(journey, /createPackagedWorker|createBoundWorkerApplication|createApplicationRequestHandler|\.setContent\(|syntheticCheckout\s*=|syntheticCatalogue\s*=|test\.skip|bypassCSP/u);
});

test("scheduled recovery remains one opt-in module handler with no configured cron, public route or default Worker activation", async () => {
  const packaged = await readFile(path.join(sourceRoot, "adapters/worker-package.ts"), "utf8");
  const bound = await readFile(path.join(sourceRoot, "adapters/worker-application.ts"), "utf8");
  const runner = await readFile(path.join(sourceRoot, "adapters/worker-proof-reconciliation.ts"), "utf8");
  const worker = await readFile(path.join(sourceRoot, "adapters/worker.ts"), "utf8");
  const config = JSON.parse(await readFile(path.join(sourceRoot, "../wrangler.jsonc"), "utf8"));
  assert.equal(config.triggers, undefined); assert.equal(config.vars?.RF_PROOF_RECONCILIATION, undefined);
  assert.equal((packaged.match(/async scheduled\(/gu) ?? []).length, 1);
  assert.match(packaged, /parseProofReconciliationOptions\(env\.RF_PROOF_RECONCILIATION\)/u);
  assert.match(bound, /runProofReconciliation\(options/u);
  assert.match(bound, /createHyperdrivePgRequestSession\(\{ connectionString \}, infrastructure\.pgClients, signal\)/u);
  assert.match(runner, /reconcileNextReservation\(/u);
  assert.doesNotMatch(runner, /reconcileReservations\(|\.fetch\(|\/api\/|\.delete\(|process\.env/u);
  assert.doesNotMatch(worker, /scheduled|reconcil/iu);
});

test("Telegram staff reconciliation stays opt-in, locked, metadata-only and shares the whole-manifest finalizer", async () => {
  const domain = await readFile(path.join(sourceRoot, "notifications/telegram-receipt.ts"), "utf8");
  const http = await readFile(path.join(sourceRoot, "workflows/telegram-receipt-admin.ts"), "utf8");
  const command = domain.slice(domain.indexOf("public async reconcileForStaff"), domain.indexOf("  /** Library-only staff recovery"));
  assert.match(domain, /FOR UPDATE OF a, o/u);
  assert.match(command, /withinTransaction\(this\.database/u);
  assert.match(command, /this\.lockedAttempt\(attemptId\)/u);
  assert.match(command, /this\.finalize\(attempt, receipt, context\)/u);
  assert.match(domain, /await this\.finalize\(attempt, receipt\)/u);
  assert.match(domain, /SELECT rf_telegram_receipt_complete\(\$1, \$2\) AS complete/u);
  assert.doesNotMatch(command, /\.submit\(|deliverTelegramPart\(|\.claim\(|\.finish\(|\.prepareCapability\(|\.issue\(|UPDATE payment_attempts|DELETE FROM|UPDATE telegram_delivery_parts/u);
  assert.doesNotMatch(http, /objects\.|validateSingleP6ProofImage|Uint8Array|proof_path|file_id|api\.telegram|process\.env|console\./u);
  assert.match(http, /createProtectedAdminRequestHandler\(configInput/u);
  assert.match(http, /mapP6OperationError\(error\)/u);
  const active = (await Promise.all(["composition.ts", "app.ts", "routes.ts", "adapters/worker.ts", "adapters/worker-production.ts"].map((file) => readFile(path.join(sourceRoot, file), "utf8")))).join("\n");
  assert.doesNotMatch(active, /telegram-receipt-admin|reconcile-receipt|createTelegramReceiptAdminRequestHandler/u);
});

test("Telegram recovery remains an explicit hidden staff library command with generation-scoped evidence and no public renewal", async () => {
  const domain = await readFile(path.join(sourceRoot, "notifications/telegram-receipt.ts"), "utf8");
  const command = domain.slice(domain.indexOf("public async recoverForStaff"), domain.indexOf("private async finalize"));
  assert.match(command, /parseTelegramReceiptRecovery\(input\)/u);
  assert.match(command, /withinTransaction\(this\.database/u);
  assert.match(command, /this\.lockedAttempt\(attemptId\)/u);
  assert.match(command, /INSERT INTO telegram_receipt_recoveries/u);
  assert.match(command, /recordTelegramOrderEvent\(this\.database/u);
  assert.doesNotMatch(command, /deliverTelegramPart\(|\.submit\(|\.finish\(|DELETE FROM|UPDATE telegram_receipts|UPDATE telegram_delivery_parts|state = 'paid'|status =/u);
  assert.match(domain, /WHERE event_id = \$1;", \[receipt.event_id, timestamp\]/u);
  const active = (await Promise.all(["composition.ts", "app.ts", "routes.ts", "adapters/worker.ts", "adapters/worker-production.ts", "workflows/telegram-receipt-admin.ts", "workflows/telegram-receipt-http.ts", "workflows/p5-public.ts"].map((file) => readFile(path.join(sourceRoot, file), "utf8")))).join("\n");
  assert.doesNotMatch(active, /recoverForStaff|parseTelegramReceiptRecovery/u);
  const ledger = await readFile(path.join(sourceRoot, "notifications/telegram-ledger.ts"), "utf8");
  assert.equal((ledger.match(/rf_telegram_event_sendable\(event_id\)/gu) ?? []).length, 2, "both old-event candidate admission and terminal housekeeping must skip superseded generations");
});

test("Telegram recovery handoff keeps phone codes distinct from browser authority and shares staff recovery transaction without activation", async () => {
  const handoff = await readFile(path.join(sourceRoot, "notifications/telegram-recovery-handoff.ts"), "utf8");
  const receipt = await readFile(path.join(sourceRoot, "notifications/telegram-receipt.ts"), "utf8");
  const create = handoff.slice(handoff.indexOf("public async create"), handoff.indexOf("public async lockPending"));
  const redeem = handoff.slice(handoff.indexOf("public async redeem"), handoff.indexOf("private async digest"));
  assert.doesNotMatch(create, /FROM orders|FROM payment_attempts|recoverForStaff|\.issue\(/u);
  assert.match(handoff, /crypto\.getRandomValues\(new Uint8Array\(32\)\)/u);
  assert.match(handoff, /crypto\.subtle\.digest\("SHA-256"/u);
  assert.match(redeem, /WHERE secret_sha256 = \$1 AND order_reference = \$2/u);
  assert.doesNotMatch(redeem, /recoverForStaff|\.recover\(|support_code = \$1 AND order_reference|UPDATE payment_attempts/u);
  assert.match(receipt, /if \(handoffCode !== undefined\) await handoff\.lockPending\(handoffCode, attempt\.public_reference\)/u);
  assert.match(receipt, /if \(handoffCode !== undefined\) await handoff\.bind\(handoffCode, id\)/u);
  assert.doesNotMatch(handoff, /fetch\(|console\.|process\.env|localStorage|sessionStorage|indexedDB|sendBeacon|api\.telegram|objects\./u);
  const active = (await Promise.all(["composition.ts", "routes.ts", "adapters/worker-production.ts", "workflows/telegram-receipt-admin.ts", "workflows/telegram-receipt-http.ts", "workflows/p5-public.ts"].map((file) => readFile(path.join(sourceRoot, file), "utf8")))).join("\n");
  assert.doesNotMatch(active, /createRecoveryHandoff|redeemRecoveryHandoff|authorizeRecoveryHandoff|telegram-recovery-handoff/u);
});


test("Telegram handoff admission and retention have one SQL policy owner and no runtime activation", async () => {
  const sql = await readFile(path.join(sourceRoot, "../migrations/0015_telegram_handoff_admission.sql"), "utf8");
  const handoff = await readFile(path.join(sourceRoot, "notifications/telegram-recovery-handoff.ts"), "utf8");
  assert.match(sql, /BEFORE INSERT ON telegram_recovery_handoffs/u);
  assert.match(sql, /PERFORM 1 FROM public\.telegram_handoff_admission WHERE singleton FOR UPDATE/u);
  assert.match(sql, /ORDER BY expires_at, support_code LIMIT 100 FOR UPDATE SKIP LOCKED/u);
  assert.match(sql, /SELECT 1 FROM public\.telegram_recovery_handoffs LIMIT 1000/u);
  assert.equal((sql.match(/SET search_path = pg_catalog, public, pg_temp/gu) ?? []).length, 3);
  assert.doesNotMatch(sql, /DELETE FROM (?:public\.)?(?:telegram_receipt_recoveries|order_events|audit_events|orders|telegram_delivery_)/u);
  assert.match(handoff, /SELECT rf_prune_telegram_handoffs\(\) AS removed/u);
  assert.doesNotMatch(handoff, /setInterval|setTimeout|\b120\b|DELETE FROM|fetch\(/u);
  const active = (await Promise.all(["composition.ts", "app.ts", "routes.ts", "adapters/worker-production.ts", "adapters/worker-application.ts", "adapters/worker.ts"].map((file) => readFile(path.join(sourceRoot, file), "utf8")))).join("\n");
  assert.doesNotMatch(active, /telegram.handoff|pruneExpired|createRecoveryHandoff|redeemRecoveryHandoff/u);
});


test("Telegram handoff HTTP reuses shared security and lifetime owners without mounting raw recovery or file surfaces", async () => {
  const http = await readFile(path.join(sourceRoot, "workflows/telegram-handoff-http.ts"), "utf8");
  assert.match(http, /createProtectedAdminRequestHandler\(configInput, options/u);
  assert.match(http, /validateAdminMutationRequest\(request, config\)/u);
  assert.match(http, /parseTelegramReceiptRecovery\(recovery\)/u);
  assert.match(http, /mapP6OperationError\(error\)/u);
  assert.equal((http.match(/withinReceiptLifetime\(request.signal/gu) ?? []).length, 2);
  assert.equal((http.match(/readBoundedJsonBody\(request, BODY_LIMIT, \{ signal, strict: true \}\)/gu) ?? []).length, 2);
  assert.doesNotMatch(http, /recoverForStaff|objects\.|validateSingleP6ProofImage|api\.telegram|console\.|process\.env|localStorage|sessionStorage/u);
  const active = (await Promise.all(["composition.ts", "app.ts", "routes.ts", "adapters/worker.ts", "adapters/worker-application.ts", "adapters/worker-production.ts"].map((file) => readFile(path.join(sourceRoot, file), "utf8")))).join("\n");
  assert.doesNotMatch(active, /telegram-handoff-http|createTelegramHandoff|instapay-recovery-handoff|authorize-recovery-handoff/u);
});


test("Worker handoff admission has one bounded identity key owner and remains outside active composition", async () => {
  const adapter = await readFile(path.join(sourceRoot, "adapters/worker-handoff-admission.ts"), "utf8");
  assert.match(adapter, /withinReceiptLifetime\(signal/u);
  assert.match(adapter, /crypto\.subtle\.deriveKey/u); assert.match(adapter, /crypto\.subtle\.sign\("HMAC"/u);
  assert.doesNotMatch(adapter, /X-Forwarded-For|True-Client-IP|requestId|Date\.now|new Map|console\.|fetch\(|process\.env|localStorage/u);
  const active = (await Promise.all(["composition.ts", "routes.ts", "adapters/worker.ts", "adapters/worker-application.ts", "adapters/worker-production.ts"].map((file) => readFile(path.join(sourceRoot, file), "utf8")))).join("\n");
  assert.doesNotMatch(active, /worker-handoff-admission|createWorkerHandoffAdmission/u);
});

test("Strict handoff D1 budget owns atomic admission without identities business schema or active binding", async () => {
  const budget = await readFile(path.join(sourceRoot, "adapters/worker-handoff-budget.ts"), "utf8");
  const schema = await readFile(path.join(sourceRoot, "../d1-admission/0001_handoff_request_budgets.sql"), "utf8");
  assert.match(budget, /UPDATE handoff_request_budgets SET/u); assert.match(budget, /RETURNING admitted/u);
  assert.doesNotMatch(budget, /SELECT |Date\.now|new Map|requestId|CF-Connecting|orders|payment_attempts|console\.|fetch\(/u);
  assert.match(schema, /STRICT, WITHOUT ROWID/u);
  const active = (await Promise.all(["composition.ts", "routes.ts", "adapters/worker.ts", "adapters/worker-application.ts"].map((file) => readFile(path.join(sourceRoot, file), "utf8")))).join("\n");
  assert.doesNotMatch(active, /worker-handoff-budget|createStrictHandoffAdmission|handoff_request_budgets/u);
});

test("Telegram workflow session composes only shared domain owners without active imports or private storage", async () => {
  const session = await readFile(path.join(sourceRoot, "adapters/telegram-workflow-session.ts"), "utf8");
  for (const owner of ["new P5OrderRepository(sql, config)", "new TelegramReceiptWorkflow(sql, capabilities, orders, target, sender)", "withinReceiptLifetime(parent"]) assert.ok(session.includes(owner), owner);
  assert.doesNotMatch(session, /recoverForStaff|createR2|PrivateObject|process\.env|console\.|fetch\(|D1Database|BEGIN|COMMIT|ROLLBACK/u);
  const active = (await Promise.all(["composition.ts", "routes.ts", "adapters/worker.ts", "adapters/worker-application.ts", "adapters/worker-package.ts"].map((file) => readFile(path.join(sourceRoot, file), "utf8")))).join("\n");
  assert.doesNotMatch(active, /telegram-workflow-session|createTelegramWorkflowSession/u);
});

test("Hidden browser handoff owns only transient protocol state and reuses byte lifecycle without active wiring", async () => {
  const client = await readFile(path.join(sourceRoot, "checkout/telegram-handoff.ts"), "utf8");
  const contract = await readFile(path.join(sourceRoot, "workflows/telegram-handoff-contract.ts"), "utf8");
  assert.match(client, /new NativeHttpTransport\(options, 1\)/u); assert.match(client, /jsonResponseValue\(response, signal, HANDOFF_RESPONSE_LIMIT\)/u);
  assert.match(client, /#challenge/u); assert.match(client, /#continuation/u);
  assert.doesNotMatch(client, /localStorage|sessionStorage|indexedDB|sendBeacon|console\.|setInterval|setTimeout|document\.|window\.|\.innerHTML|new TelegramRecoveryHandoff/u);
  assert.doesNotMatch(contract, /\bimport\b|database|fetch\(|crypto\.|Hono/u);
  const active = (await Promise.all(["composition.ts", "routes.ts", "adapters/worker-application.ts", "checkout/entry.ts", "checkout/view.ts"].map((f) => readFile(path.join(sourceRoot, f), "utf8")))).join("\n");
  assert.doesNotMatch(active, /checkout\/telegram-handoff|TelegramHandoffClient/u);
});

test("Handoff and receipt widgets reuse the one explicit provider lifecycle without mounting recovery in checkout", async () => {
  const widget = await readFile(path.join(sourceRoot, "checkout/verification.ts"), "utf8");
  assert.equal((widget.match(/api\.render\(/gu) ?? []).length, 1);
  assert.equal((widget.match(/return this\.mountAction\(/gu) ?? []).length, 3);
  assert.match(widget, /isTelegramHandoffToken\);/u);
  assert.match(widget, /mountReceipt[\s\S]*return this\.mountAction\(container, operation === "send" \? P6_PROOF_ACTION : TELEGRAM_RECEIPT_STATUS_ACTION,/u);
  assert.match(widget, /isTelegramReceiptVerificationToken\);/u);
  assert.doesNotMatch(widget, /fetch\(|createElement\("script"\)|localStorage|sessionStorage|setInterval/u);
  const active = (await Promise.all(["checkout/entry.ts", "checkout/view.ts", "checkout/session.ts"].map((f) => readFile(path.join(sourceRoot, f), "utf8")))).join("\n");
  assert.doesNotMatch(active, /mountHandoff|TelegramHandoffClient|mountReceipt|TelegramReceiptView/u);
});
