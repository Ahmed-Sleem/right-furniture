import assert from "node:assert/strict";
import test from "node:test";

import { createNodeAdminShellHandler } from "../src/adapters/admin-node.js";
import { handleWorkerAdminShellRequest } from "../src/adapters/admin-worker.js";
import { handleWorkerFoundationRequest } from "../src/adapters/worker.js";
import { TEST_FOUNDATION_CONFIG } from "../src/config.js";
import { createSyntheticAccessFixture, TEST_ADMIN_SECURITY_INPUT } from "./support/access-fixtures.js";

const CSRF_TOKEN = "c".repeat(32);

async function comparableResponse(response: Response): Promise<{
  readonly status: number;
  readonly body: unknown;
  readonly cacheControl: string | null;
  readonly csrfCookie: string | null;
  readonly contentSecurityPolicy: string | null;
}> {
  return {
    status: response.status,
    body: await response.json(),
    cacheControl: response.headers.get("Cache-Control"),
    csrfCookie: response.headers.get("Set-Cookie"),
    contentSecurityPolicy: response.headers.get("Content-Security-Policy"),
  };
}

test("P3 Node and Worker admin seams have identical protected bootstrap behavior", async () => {
  const fixture = await createSyntheticAccessFixture();
  const token = await fixture.issueAssertion();
  const options = {
    assertionVerifier: fixture.verifier,
    csrfTokenFactory: () => CSRF_TOKEN,
    now: () => 1_000,
  };
  const nodeHandler = createNodeAdminShellHandler(TEST_ADMIN_SECURITY_INPUT, options);
  const request = new Request("https://admin.synthetic.test/api/v1/admin/bootstrap", {
    headers: {
      Host: "admin.synthetic.test",
      "Cf-Access-Jwt-Assertion": token,
      "X-Request-ID": "rf_p3adapterparity1",
    },
  });

  const [nodeResult, workerResult] = await Promise.all([
    comparableResponse(await nodeHandler(request.clone())),
    comparableResponse(await handleWorkerAdminShellRequest(request.clone(), TEST_ADMIN_SECURITY_INPUT, options)),
  ]);
  assert.deepEqual(workerResult, nodeResult);
});

test("P3 remains safely unavailable from the default Worker until an injected composition bundle supplies it", async () => {
  const response = await handleWorkerFoundationRequest(
    new Request("https://backend.synthetic.test/api/v1/admin/bootstrap"),
    TEST_FOUNDATION_CONFIG,
  );

  assert.equal(response.status, 503);
  const body = await response.json() as { error: { code: string; message: string; request_id: string } };
  assert.equal(body.error.code, "service_unavailable");
  assert.equal(body.error.message, "The service is not configured for this environment.");
  assert.match(body.error.request_id, /^rf_[A-Za-z0-9_-]{16,96}$/);
});

test("P3 Worker seam fails closed for malformed security configuration", async () => {
  const response = await handleWorkerAdminShellRequest(
    new Request("https://admin.synthetic.test/api/v1/admin/bootstrap", {
      headers: { "X-Request-ID": "rf_p3configfail1234" },
    }),
    { ...TEST_ADMIN_SECURITY_INPUT, approvedEmails: ["bad.synthetic@example.test"] },
  );

  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.deepEqual(await response.json(), {
    error: {
      code: "service_unavailable",
      message: "The service is not configured for this environment.",
      request_id: "rf_p3configfail1234",
    },
  });
});
