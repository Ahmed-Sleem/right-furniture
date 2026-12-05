import assert from "node:assert/strict";
import test from "node:test";

import { createNodeFoundationHandler } from "../src/adapters/node.js";
import { TEST_FOUNDATION_CONFIG } from "../src/config.js";
import { handleWorkerFoundationRequest } from "../src/adapters/worker.js";

async function comparableResponse(response: Response): Promise<{
  status: number;
  requestId: string | null;
  cacheControl: string | null;
  body: unknown;
}> {
  return {
    status: response.status,
    requestId: response.headers.get("X-Request-ID"),
    cacheControl: response.headers.get("Cache-Control"),
    body: await response.json(),
  };
}

test("Node and Worker adapter seams have identical read-only HTTP behavior", async () => {
  const nodeHandler = createNodeFoundationHandler(TEST_FOUNDATION_CONFIG);
  const request = new Request("https://backend.test/missing", {
    headers: { "X-Request-ID": "rf_adapterparity123" },
  });

  const [nodeResult, workerResult] = await Promise.all([
    comparableResponse(await nodeHandler(request.clone())),
    comparableResponse(await handleWorkerFoundationRequest(request.clone(), TEST_FOUNDATION_CONFIG)),
  ]);

  assert.deepEqual(workerResult, nodeResult);
});

test("Worker seam fails closed without exposing invalid configuration", async () => {
  const response = await handleWorkerFoundationRequest(
    new Request("https://backend.test/api/v1/health", {
      headers: { "X-Request-ID": "rf_configurationfail" },
    }),
    { ...TEST_FOUNDATION_CONFIG, RF_ENABLE_PUBLIC_WRITES: "true" },
  );

  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), {
    error: {
      code: "service_unavailable",
      message: "The service is not configured for this environment.",
      request_id: "rf_configurationfail",
    },
  });
});
