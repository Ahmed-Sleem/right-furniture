import assert from "node:assert/strict";
import test from "node:test";

import { createNodeP6AdminHandler } from "../src/adapters/p6-node.js";
import { handleWorkerFoundationRequest } from "../src/adapters/worker.js";
import { handleWorkerP6AdminRequest } from "../src/adapters/p6-worker.js";
import { TEST_FOUNDATION_CONFIG } from "../src/config.js";
import { P6ProofCapabilityService } from "../src/workflows/p6-capability.js";
import { P6ProofValidationError, validateSingleP6ProofImage } from "../src/workflows/p6-image.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER } from "../src/security/admin-security.js";
import { TEST_ADMIN_SECURITY_INPUT, createSyntheticAccessFixture } from "./support/access-fixtures.js";
import {
  P6_ATTEMPT_ID,
  P6_CSRF_TOKEN,
  P6_NOW,
  P6_ORDER_ID,
  P6_ORDER_REFERENCE,
  createP6SyntheticStore,
  p6Jpeg,
  p6Png,
  p6Webp,
} from "./support/p6-fixtures.js";

function adminRequest(token: string, path: string, body?: unknown, overrides: RequestInit = {}): Request {
  const headers = new Headers(overrides.headers);
  if (!headers.has("Host")) headers.set("Host", TEST_ADMIN_SECURITY_INPUT.expectedAdminHost);
  if (!headers.has("Cf-Access-Jwt-Assertion")) headers.set("Cf-Access-Jwt-Assertion", token);
  if (body !== undefined) {
    if (!headers.has("Origin")) headers.set("Origin", `https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`);
    if (!headers.has("Sec-Fetch-Site")) headers.set("Sec-Fetch-Site", "same-origin");
    if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    if (!headers.has("Cookie")) headers.set("Cookie", `${ADMIN_CSRF_COOKIE}=${P6_CSRF_TOKEN}`);
    if (!headers.has(ADMIN_CSRF_HEADER)) headers.set(ADMIN_CSRF_HEADER, P6_CSRF_TOKEN);
  }
  return new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}${path}`, {
    method: body === undefined ? "GET" : "POST",
    ...overrides,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test("P6 issues an attempt-bound 24-hour HMAC capability and accepts exactly one bounded detected proof image only for manual review", async () => {
  const store = await createP6SyntheticStore();
  try {
    const issue = await store.workflow.issueUploadCapability(P6_ATTEMPT_ID, P6_ORDER_REFERENCE);
    assert.equal(new Date(issue.expiresAt).getTime() - P6_NOW, 86_400_000);
    assert.equal((await store.capabilities.verify(issue.capability, { attemptId: "30000000-0000-7000-8000-000000000002" })).kind, "invalid");
    assert.equal((await store.capabilities.verify(`${issue.capability}x`)).kind, "invalid");
    const afterExpiry = new P6ProofCapabilityService(new TextEncoder().encode("synthetic-p6-capability-key-material-0001"), { now: () => P6_NOW + 86_400_001 });
    assert.equal((await afterExpiry.verify(issue.capability)).kind, "expired");
    const valid = await store.capabilities.verify(issue.capability);
    assert.equal(valid.kind, "valid");
    if (valid.kind !== "valid") throw new Error("test capability must verify");
    await assert.rejects(() => store.repository.reserveProof(valid.claims, {
      mediaType: "image/png", byteSize: 45, width: 4096, height: 4096,
      checksumSha256: "a".repeat(64),
    }), /invalid_proof/);

    await assert.rejects(() => store.workflow.submitProof(issue.capability, []), P6ProofValidationError);
    await assert.rejects(() => store.workflow.submitProof(issue.capability, [p6Png(), p6Png()]), P6ProofValidationError);
    await assert.rejects(() => validateSingleP6ProofImage([new Uint8Array(2 * 1024 * 1024 + 1)]), P6ProofValidationError);
    await assert.rejects(() => validateSingleP6ProofImage([p6Png(4097, 1)]), P6ProofValidationError);
    await assert.rejects(() => validateSingleP6ProofImage([p6Png(4096, 4096)]), P6ProofValidationError);
    assert.equal((await validateSingleP6ProofImage([p6Jpeg()])).mediaType, "image/jpeg");
    assert.equal((await validateSingleP6ProofImage([p6Webp()])).mediaType, "image/webp");
    await assert.rejects(() => validateSingleP6ProofImage([new Uint8Array([37, 80, 68, 70, 45, 1, 2, 3, 4, 5, 6, 7])]), P6ProofValidationError);
    const truncatedPng = new Uint8Array(24);
    truncatedPng.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82], 0);
    truncatedPng.set([0, 0, 0, 2, 0, 0, 0, 2], 16);
    await assert.rejects(() => validateSingleP6ProofImage([truncatedPng]), P6ProofValidationError);
    await assert.rejects(() => validateSingleP6ProofImage([p6Jpeg().slice(0, -2)]), P6ProofValidationError);
    const webpWithTrailingData = new Uint8Array(p6Webp().byteLength + 1);
    webpWithTrailingData.set(p6Webp());
    await assert.rejects(() => validateSingleP6ProofImage([webpWithTrailingData]), P6ProofValidationError);
    const webpWithTruncatedInternalChunk = new Uint8Array(p6Webp().byteLength + 8);
    webpWithTruncatedInternalChunk.set(p6Webp());
    webpWithTruncatedInternalChunk[4] = 30; // RIFF length for the 38-byte synthetic container.
    webpWithTruncatedInternalChunk.set([74, 85, 78, 75, 1, 0, 0, 0], p6Webp().byteLength);
    await assert.rejects(() => validateSingleP6ProofImage([webpWithTruncatedInternalChunk]), P6ProofValidationError);

    const receipt = await store.workflow.submitProof(issue.capability, [p6Png()]);
    assert.deepEqual(receipt, { paymentState: "awaiting_manual_check" });
    assert.equal(JSON.stringify(receipt).includes("paid"), false);
    await assert.rejects(() => store.workflow.submitProof(issue.capability, [p6Png()]), /capability_(?:used|invalid)/);

    const state = await store.database.query<{ payment_state: string; order_status: string; attempt_state: string; proof_state: string; filename: string | null }>(`
      SELECT o.payment_state, o.status AS order_status, a.state AS attempt_state, p.state AS proof_state, NULL::text AS filename
      FROM orders o JOIN payment_attempts a ON a.order_id = o.id JOIN proof_objects p ON p.payment_attempt_id = a.id
      WHERE a.id = '${P6_ATTEMPT_ID}';
    `);
    assert.deepEqual(state.rows, [{ payment_state: "awaiting_manual_check", order_status: "new", attempt_state: "awaiting_manual_check", proof_state: "accepted", filename: null }]);
    const raw = await store.database.query<{ object_key: string; checksum_sha256: string }>("SELECT object_key, checksum_sha256 FROM proof_objects;");
    assert.match(raw.rows[0]!.object_key, /^proof\/synthetic-[0-9]{32}$/u);
    assert.match(raw.rows[0]!.checksum_sha256, /^[a-f0-9]{64}$/u);
  } finally {
    await store.database.close();
  }
});

test("P6 reconciliation finalizes a matching interrupted private object and fences/abandons a missing reservation without replacement", async () => {
  const first = await createP6SyntheticStore();
  try {
    const issued = await first.workflow.issueUploadCapability(P6_ATTEMPT_ID, P6_ORDER_REFERENCE);
    const verified = await first.capabilities.verify(issued.capability);
    assert.equal(verified.kind, "valid");
    if (verified.kind !== "valid") throw new Error("test capability must verify");
    const image = await validateSingleP6ProofImage([p6Png()]);
    const reservation = await first.repository.reserveProof(verified.claims, image);
    await first.objects.put({ objectKey: reservation.objectKey, bytes: image.bytes, mediaType: image.mediaType });
    first.advance(86_400_000 + 15 * 60_000);
    assert.deepEqual(await first.workflow.reconcileReservations(1), { finalized: 1, abandoned: 0, deferred: 0 });
    assert.equal((await first.repository.getPrivateProof(P6_ATTEMPT_ID)).objectKey, reservation.objectKey);
  } finally {
    await first.database.close();
  }

  const second = await createP6SyntheticStore();
  try {
    const issued = await second.workflow.issueUploadCapability(P6_ATTEMPT_ID, P6_ORDER_REFERENCE);
    const verified = await second.capabilities.verify(issued.capability);
    assert.equal(verified.kind, "valid");
    if (verified.kind !== "valid") throw new Error("test capability must verify");
    const image = await validateSingleP6ProofImage([p6Png()]);
    const reservation = await second.repository.reserveProof(verified.claims, image);
    assert.equal(second.objects.has(reservation.objectKey), false);
    second.advance(86_400_000 + 15 * 60_000);
    assert.deepEqual(await second.workflow.reconcileReservations(1), { finalized: 0, abandoned: 1, deferred: 0 });
    assert.equal(second.objects.has(reservation.objectKey), false);
    await assert.rejects(() => second.workflow.submitProof(issued.capability, [p6Png()]), /capability_(?:used|invalid|expired)/);
    const retry = await second.workflow.issueUploadCapability(P6_ATTEMPT_ID, P6_ORDER_REFERENCE);
    assert.deepEqual(await second.workflow.submitProof(retry.capability, [p6Png()]), { paymentState: "awaiting_manual_check" });
  } finally {
    await second.database.close();
  }
});

test("P6 protected proof read/review reuses the P3 shell, requires external reconciliation, and never mounts a public proof route", async () => {
  const store = await createP6SyntheticStore();
  const access = await createSyntheticAccessFixture();
  const assertion = await access.issueAssertion();
  const logs: unknown[] = [];
  try {
    const issue = await store.workflow.issueUploadCapability(P6_ATTEMPT_ID, P6_ORDER_REFERENCE);
    await store.workflow.submitProof(issue.capability, [p6Png()]);
    const node = createNodeP6AdminHandler(TEST_ADMIN_SECURITY_INPUT, { workflow: store.workflow }, {
      admin: { assertionVerifier: access.verifier, now: () => P6_NOW, onSafeRequestLog: (record) => logs.push(record) },
    });
    const path = `/api/v1/admin/instapay/attempts/${P6_ATTEMPT_ID}`;
    assert.equal((await node(adminRequest(assertion, `${path}/proof`, undefined, { headers: { Host: "www.synthetic-shop.test" } }))).status, 404);
    const proof = await node(adminRequest(assertion, `${path}/proof`));
    assert.equal(proof.status, 200);
    assert.equal(proof.headers.get("Cache-Control"), "no-store");
    assert.equal(proof.headers.get("Content-Disposition"), "attachment; filename=private-payment-proof");
    assert.equal(proof.headers.get("X-Content-Type-Options"), "nosniff");
    assert.match(proof.headers.get("Content-Security-Policy") ?? "", /sandbox/u);
    assert.deepEqual(new Uint8Array(await proof.arrayBuffer()), p6Png());

    assert.equal((await node(adminRequest(assertion, `${path}/confirm`, { expected_revision: 2 }))).status, 400);
    const confirmed = await node(adminRequest(assertion, `${path}/confirm`, { expected_revision: 2, external_match_confirmed: true,transfer_code:"RF-SYNTHETIC-TRANSFER-0001",amount_piastres:350000 }));
    assert.equal(confirmed.status, 200);
    assert.deepEqual((await confirmed.json() as { data: unknown }).data, { payment_state: "paid", revision: 3 });
    const after = await store.database.query<{ payment_state: string; status: string }>(`SELECT payment_state, status FROM orders WHERE id = '${P6_ORDER_ID}';`);
    assert.deepEqual(after.rows, [{ payment_state: "paid", status: "new" }], "payment review must not shortcut order status");
    await assert.rejects(() => store.database.exec("UPDATE proof_objects SET state = 'abandoned' WHERE state = 'accepted';"), /accepted proof is immutable/);
    const audit = await store.database.query<{ action: string }>("SELECT action FROM audit_events WHERE entity_type = 'payment_attempt' ORDER BY created_at, id;");
    assert.deepEqual(audit.rows.map((row) => row.action), ["instapay_proof_reserved", "instapay_proof_accepted", "instapay_manually_confirmed"]);
    assert.equal(JSON.stringify(logs).includes(assertion), false);
    assert.equal(JSON.stringify(logs).includes(P6_ORDER_REFERENCE), false);

    const worker = await handleWorkerP6AdminRequest(adminRequest(assertion, `${path}/proof`), TEST_ADMIN_SECURITY_INPUT, { workflow: store.workflow }, { admin: { assertionVerifier: access.verifier, now: () => P6_NOW } });
    assert.equal(worker.status, 200, "unmounted Worker seam matches the protected Node seam");
    const foundation = await handleWorkerFoundationRequest(new Request(`https://www.synthetic-shop.test/api/v1/public/instapay/attempts/${P6_ATTEMPT_ID}/proof`), TEST_FOUNDATION_CONFIG);
    assert.equal(foundation.status, 404, "current public foundation does not expose any P6 proof path");
  } finally {
    await store.database.close();
  }
});

test("P6 protected staff can explicitly reject only an accepted awaiting-review proof with a bounded reconciliation reason", async () => {
  const store = await createP6SyntheticStore();
  const access = await createSyntheticAccessFixture();
  const assertion = await access.issueAssertion();
  try {
    const issue = await store.workflow.issueUploadCapability(P6_ATTEMPT_ID, P6_ORDER_REFERENCE);
    await store.workflow.submitProof(issue.capability, [p6Png()]);
    const admin = createNodeP6AdminHandler(TEST_ADMIN_SECURITY_INPUT, { workflow: store.workflow }, { admin: { assertionVerifier: access.verifier, now: () => P6_NOW } });
    const path = `/api/v1/admin/instapay/attempts/${P6_ATTEMPT_ID}/reject`;
    assert.equal((await admin(adminRequest(assertion, path, { expected_revision: 2 }))).status, 400);
    const rejected = await admin(adminRequest(assertion, path, { expected_revision: 2, rejection_reason: "Synthetic transfer could not be reconciled" }));
    assert.equal(rejected.status, 200);
    assert.deepEqual((await rejected.json() as { data: unknown }).data, { payment_state: "rejected", revision: 3 });
    assert.equal((await store.workflow.readPrivateProof(P6_ATTEMPT_ID)).mediaType, "image/png", "rejection retains the accepted private proof");
  } finally {
    await store.database.close();
  }
});

test("P6 SQL guard freezes proof metadata and permits only reserved-to-accepted or abandoned transitions", async () => {
  const store = await createP6SyntheticStore();
  try {
    await store.database.exec(`
      UPDATE payment_attempts SET state = 'proof_reserved' WHERE id = '${P6_ATTEMPT_ID}';
      UPDATE orders SET payment_state = 'proof_reserved', revision = revision + 1 WHERE id = '${P6_ORDER_ID}';
      INSERT INTO proof_objects (
        id, payment_attempt_id, object_key, media_type, byte_size, width, height, checksum_sha256, state, accepted_at
      ) VALUES (
        '80000000-0000-7000-8000-000000000001', '${P6_ATTEMPT_ID}', 'proof/synthetic-transition-guard',
        'image/png', 45, 2, 2, 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd', 'reserved', NULL
      );
    `);
    await assert.rejects(
      () => store.database.exec("UPDATE proof_objects SET byte_size = 46 WHERE object_key = 'proof/synthetic-transition-guard';"),
      /proof object metadata is immutable/,
    );
    await assert.rejects(
      () => store.database.exec("UPDATE proof_objects SET state = 'awaiting_manual_check' WHERE object_key = 'proof/synthetic-transition-guard';"),
      /illegal proof object transition: reserved -> awaiting_manual_check/,
    );
    await store.database.exec("UPDATE proof_objects SET state = 'accepted', accepted_at = CURRENT_TIMESTAMP WHERE object_key = 'proof/synthetic-transition-guard';");
    await assert.rejects(
      () => store.database.exec("UPDATE proof_objects SET state = 'abandoned' WHERE object_key = 'proof/synthetic-transition-guard';"),
      /accepted proof is immutable/,
    );
  } finally {
    await store.database.close();
  }
});
