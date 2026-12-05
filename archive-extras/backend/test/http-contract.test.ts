import assert from "node:assert/strict";
import test from "node:test";

import { createNodeFoundationHandler } from "../src/adapters/node.js";
import { TEST_FOUNDATION_CONFIG } from "../src/config.js";
import { emptyObjectSchema, InputValidationError, validateInput } from "../src/validation.js";

const handler = createNodeFoundationHandler(TEST_FOUNDATION_CONFIG);

test("the only P1 route is a safe, read-only health response", async () => {
  const response = await handler(
    new Request("https://backend.test/api/v1/health", {
      headers: { "X-Request-ID": "rf_1234567890abcdef" },
    }),
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Request-ID"), "rf_1234567890abcdef");
  assert.deepEqual(await response.json(), {
    data: { status: "ok", phase: "p1-foundation" },
    request_id: "rf_1234567890abcdef",
  });
});

test("P1 exposes no write route and keeps unknown routes inside the safe error envelope", async () => {
  const response = await handler(
    new Request("https://backend.test/api/v1/health", {
      method: "POST",
      headers: { "X-Request-ID": "unsafe value" },
    }),
  );

  assert.equal(response.status, 404);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const body = await response.json() as { error: { code: string; message: string; request_id: string } };
  assert.equal(body.error.code, "not_found");
  assert.equal(body.error.message, "The requested route does not exist.");
  assert.match(body.error.request_id, /^rf_[A-Za-z0-9_-]{16,96}$/);
  assert.equal(body.error.request_id.includes("unsafe"), false);
});

test("the shared schema primitive rejects unknown request fields without reflecting values", () => {
  assert.deepEqual(validateInput(emptyObjectSchema, {}), {});
  assert.throws(
    () => validateInput(emptyObjectSchema, { unexpected: "private value" }),
    (error: unknown) => {
      assert.ok(error instanceof InputValidationError);
      assert.deepEqual(error.issues, ["body:unrecognized_keys"]);
      assert.equal(error.message.includes("private value"), false);
      return true;
    },
  );
});
