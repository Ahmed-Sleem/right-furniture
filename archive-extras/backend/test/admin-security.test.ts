import assert from "node:assert/strict";
import test from "node:test";

import { createNodeAdminShellHandler } from "../src/adapters/admin-node.js";
import {
  ADMIN_CSRF_COOKIE,
  ADMIN_CSRF_HEADER,
  MAX_ACCESS_SESSION_SECONDS,
  validateAdminMutationRequest,
  validateAdminSecurityConfig,
} from "../src/security/admin-security.js";
import { createSafeAdminRequestLogRecord } from "../src/security/admin-logging.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";

const CSRF_TOKEN = "a".repeat(32);

function adminRequest(
  token: string | undefined,
  path = "/api/v1/admin/bootstrap",
  overrides: RequestInit = {},
): Request {
  const headers = new Headers(overrides.headers);
  headers.set("Host", TEST_ADMIN_SECURITY_INPUT.expectedAdminHost);
  if (token !== undefined) {
    headers.set("Cf-Access-Jwt-Assertion", token);
  }
  return new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}${path}`, {
    ...overrides,
    headers,
  });
}

test("P3 validates the closed, explicit admin security configuration", () => {
  const config = validateAdminSecurityConfig(TEST_ADMIN_SECURITY_INPUT);
  assert.equal(config.expectedAdminOrigin, "https://admin.synthetic.test");
  assert.equal(config.approvedEmails.size, 3);
  assert.equal(config.maxAccessSessionSeconds, 3_600);

  assert.throws(
    () => validateAdminSecurityConfig({ ...TEST_ADMIN_SECURITY_INPUT, approvedEmails: ["only.synthetic@example.test"] }),
    /exactly three distinct approved staff addresses/,
  );
  assert.throws(
    () => validateAdminSecurityConfig({ ...TEST_ADMIN_SECURITY_INPUT, accessIssuer: "http://team.synthetic-access.test" }),
    /credential-free HTTPS URL/,
  );
  assert.throws(
    () => validateAdminSecurityConfig({
      ...TEST_ADMIN_SECURITY_INPUT,
      maxAccessSessionSeconds: MAX_ACCESS_SESSION_SECONDS + 1,
    }),
    /60 seconds through 30 days/,
  );
});

test("P3 verifies signed synthetic Access assertions and fails closed for invalid identity claims", async () => {
  const fixture = await createSyntheticAccessFixture();
  const valid = await fixture.issueAssertion();
  assert.deepEqual(await fixture.verifier.verify(valid), {
    actorId: "staff-synthetic-opaque-id",
    capability: "staff",
  });
  for (const email of TEST_ADMIN_SECURITY_INPUT.approvedEmails) {
    assert.deepEqual(await fixture.verifier.verify(await fixture.issueAssertion({ email })), {
      actorId: "staff-synthetic-opaque-id",
      capability: "staff",
    });
  }

  const now = Math.floor(Date.now() / 1_000);
  const rejected = await Promise.all([
    fixture.verifier.verify(await fixture.issueAssertion({ expiresAt: now - 1, issuedAt: now - 100 })),
    fixture.verifier.verify(await fixture.issueAssertion({ notBefore: now + 60 })),
    fixture.verifier.verify(await fixture.issueAssertion({ audience: "wrong-audience" })),
    fixture.verifier.verify(await fixture.issueAssertion({ issuer: "https://wrong.synthetic-access.test" })),
    fixture.verifier.verify(await fixture.issueAssertion({ email: "not-approved.synthetic@example.test" })),
    fixture.verifier.verify(await fixture.issueAssertion({ omitEmail: true })),
    fixture.verifier.verify(await fixture.issueAssertion({ omitNotBefore: true })),
    fixture.verifier.verify(await fixture.issueAssertion({ omitSubject: true })),
    fixture.verifier.verify(await fixture.issueAssertion({ subject: "private.synthetic@example.test" })),
    fixture.verifier.verify(await fixture.issueAssertion({ useUntrustedKey: true })),
    fixture.verifier.verify(await fixture.issueAssertion({
      expiresAt: now + TEST_ADMIN_SECURITY_INPUT.maxAccessSessionSeconds + 1,
      issuedAt: now,
    })),
  ]);
  assert.deepEqual(rejected, Array.from({ length: rejected.length }, () => undefined));

  const offboardedVerifier = fixture.createVerifier({
    ...TEST_ADMIN_SECURITY_INPUT,
    approvedEmails: [
      "replacement-one.synthetic@example.test",
      "replacement-two.synthetic@example.test",
      "replacement-three.synthetic@example.test",
    ],
  });
  assert.equal(await offboardedVerifier.verify(valid), undefined);
});

test("P3 protected bootstrap checks host and assertion, issues only a CSRF cookie, and redacts its log", async () => {
  const fixture = await createSyntheticAccessFixture();
  const token = await fixture.issueAssertion();
  const logs: unknown[] = [];
  const handler = createNodeAdminShellHandler(TEST_ADMIN_SECURITY_INPUT, {
    assertionVerifier: fixture.verifier,
    csrfTokenFactory: () => CSRF_TOKEN,
    now: () => 1_000,
    onSafeRequestLog: (record) => logs.push(record),
  });

  const response = await handler(adminRequest(token, "/api/v1/admin/bootstrap?email=private.synthetic@example.test", {
    headers: { "X-Request-ID": "rf_p3bootstrap12345" },
  }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Request-ID"), "rf_p3bootstrap12345");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.match(response.headers.get("Content-Security-Policy") ?? "", /frame-ancestors 'none'/);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal(response.headers.get("Set-Cookie"), `${ADMIN_CSRF_COOKIE}=${CSRF_TOKEN}; Path=/; Secure; SameSite=Strict`);
  assert.deepEqual(await response.json(), {
    data: {
      actor: { id: "staff-synthetic-opaque-id", capability: "staff" },
      csrf_cookie: "issued",
    },
    request_id: "rf_p3bootstrap12345",
  });
  assert.deepEqual(logs, [{
    requestId: "rf_p3bootstrap12345",
    route: "/api/v1/admin/bootstrap",
    method: "GET",
    status: 200,
    durationMs: 0,
    actorId: "staff-synthetic-opaque-id",
  }]);
  assert.equal(JSON.stringify(logs).includes(token), false);
  assert.equal(JSON.stringify(logs).includes("private.synthetic@example.test"), false);

  const missingAssertion = await handler(adminRequest(undefined));
  assert.equal(missingAssertion.status, 401);
  assert.equal(missingAssertion.headers.get("Cache-Control"), "no-store");
  assert.equal(missingAssertion.headers.get("X-Content-Type-Options"), "nosniff");
  const missingAssertionBody = await missingAssertion.json() as {
    error: { code: string; message: string; request_id: string };
  };
  assert.equal(missingAssertionBody.error.code, "unauthorized");
  assert.equal(missingAssertionBody.error.message, "The request is not authorized.");
  assert.match(missingAssertionBody.error.request_id, /^rf_[A-Za-z0-9_-]{16,96}$/);

  const wrongHost = await handler(new Request("https://worker.synthetic.test/api/v1/admin/bootstrap", {
    headers: {
      Host: "worker.synthetic.test",
      "Cf-Access-Jwt-Assertion": token,
    },
  }));
  assert.equal(wrongHost.status, 404);
  assert.equal(wrongHost.headers.get("Cache-Control"), "no-store");
  assert.equal(wrongHost.headers.get("X-Content-Type-Options"), "nosniff");
  const wrongHostBody = await wrongHost.json() as { error: { code: string } };
  assert.equal(wrongHostBody.error.code, "not_found");

  const mismatchedHostHeader = await handler(new Request("https://admin.synthetic.test/api/v1/admin/bootstrap", {
    headers: {
      Host: "worker.synthetic.test",
      "Cf-Access-Jwt-Assertion": token,
    },
  }));
  assert.equal(mismatchedHostHeader.status, 404);
});

test("P3 mutation guard requires the exact host, JSON, Origin, Fetch Metadata, and double-submit CSRF token", () => {
  const config = validateAdminSecurityConfig(TEST_ADMIN_SECURITY_INPUT);
  const valid = new Request("https://admin.synthetic.test/api/v1/admin/future-action", {
    method: "POST",
    headers: {
      Host: "admin.synthetic.test",
      Origin: "https://admin.synthetic.test",
      "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/json; charset=utf-8",
      Cookie: `${ADMIN_CSRF_COOKIE}=${CSRF_TOKEN}`,
      [ADMIN_CSRF_HEADER]: CSRF_TOKEN,
    },
  });
  assert.deepEqual(validateAdminMutationRequest(valid, config), { ok: true });

  const withHeader = (name: string, value: string): Request => {
    const headers = new Headers(valid.headers);
    headers.set(name, value);
    return new Request(valid, { headers });
  };
  const directWorkerHeaders = new Headers(valid.headers);
  directWorkerHeaders.set("Host", "worker.synthetic.test");
  const failures: Array<[string, Request]> = [
    ["origin", withHeader("Origin", "https://evil.synthetic.test")],
    ["fetch metadata", withHeader("Sec-Fetch-Site", "cross-site")],
    ["content type", withHeader("Content-Type", "application/x-www-form-urlencoded")],
    ["csrf", withHeader(ADMIN_CSRF_HEADER, "b".repeat(32))],
    ["method", new Request("https://admin.synthetic.test/api/v1/admin/future-action", { headers: valid.headers })],
    ["host", new Request("https://worker.synthetic.test/api/v1/admin/future-action", { method: "POST", headers: directWorkerHeaders })],
  ];
  for (const [_label, request] of failures) {
    assert.equal(validateAdminMutationRequest(request, config).ok, false);
  }
});

test("P3 safe log projection excludes all request secrets and query values", () => {
  const assertion = "sensitive-access-assertion";
  const record = createSafeAdminRequestLogRecord({
    request: new Request("https://admin.synthetic.test/api/v1/admin/bootstrap?email=private.synthetic@example.test", {
      headers: {
        Authorization: `Bearer ${assertion}`,
        Cookie: `${ADMIN_CSRF_COOKIE}=${CSRF_TOKEN}`,
        "Cf-Access-Jwt-Assertion": assertion,
      },
    }),
    requestId: "rf_p3logprojection1",
    status: 401,
    durationMs: 4.7,
    errorCategory: "access_denied",
  });
  assert.deepEqual(record, {
    requestId: "rf_p3logprojection1",
    route: "/api/v1/admin/bootstrap",
    method: "GET",
    status: 401,
    durationMs: 4,
    errorCategory: "access_denied",
  });
  assert.equal(JSON.stringify(record).includes(assertion), false);
  assert.equal(JSON.stringify(record).includes("private.synthetic@example.test"), false);
  assert.equal(JSON.stringify(record).includes(CSRF_TOKEN), false);
});
