import assert from "node:assert/strict";
import test from "node:test";

import {
  createApplicationRequestHandler,
  type ApplicationCompositionDependencies,
} from "../src/composition.js";
import { TEST_FOUNDATION_CONFIG, validateFoundationConfig } from "../src/config.js";
import {
  applicationRouteOwnerForRequest,
  assertApplicationRouteAuthority,
} from "../src/routes.js";
import { TEST_ADMIN_SECURITY_INPUT, createSyntheticAccessFixture } from "./support/access-fixtures.js";
import {
  P4_NOW,
  TEST_P4_WORKFLOW_INPUT,
  acceptingTurnstileVerifier,
  consultationBody,
  createP4SyntheticStore,
  publicRequest,
} from "./support/p4-fixtures.js";
import {
  TEST_P5_WORKFLOW_INPUT,
  createP5SyntheticStore,
  createSyntheticQuoteTokens,
  p5PublicRequest,
  p5QuoteBody,
} from "./support/p5-fixtures.js";
import { P6_ATTEMPT_ID, createP6SyntheticStore } from "./support/p6-fixtures.js";

const foundation = validateFoundationConfig(TEST_FOUNDATION_CONFIG);
const CSRF_TOKEN = "l".repeat(32);

function adminRequest(path: string, assertion?: string): Request {
  const headers = new Headers({ Host: TEST_ADMIN_SECURITY_INPUT.expectedAdminHost });
  if (assertion !== undefined) headers.set("Cf-Access-Jwt-Assertion", assertion);
  return new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}${path}`, { headers });
}

async function responseProblem(response: Response): Promise<{ readonly code: string; readonly message: string; readonly request_id: string }> {
  const body = await response.json() as { error: { readonly code: string; readonly message: string; readonly request_id: string } };
  return body.error;
}

test("L1 default composition keeps foundation health available while every known incomplete workflow is safely unavailable", async () => {
  const handler = createApplicationRequestHandler(foundation);

  const health = await handler(new Request("https://backend.synthetic.test/api/v1/health", {
    headers: { "X-Request-ID": "rf_l1health00000001" },
  }));
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), {
    data: { status: "ok", phase: "p1-foundation" },
    request_id: "rf_l1health00000001",
  });

  const incompletePublic = await handler(publicRequest(
    "/api/v1/public/consultations",
    consultationBody(),
    "p4-l1-incomplete-public-0000000000000001",
  ));
  assert.equal(incompletePublic.status, 503);
  assert.equal(incompletePublic.headers.get("Cache-Control"), "no-store");
  assert.equal(incompletePublic.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal((await responseProblem(incompletePublic)).code, "service_unavailable");

  const incompleteAdmin = await handler(adminRequest("/api/v1/admin/bootstrap"));
  assert.equal(incompleteAdmin.status, 503);
  assert.equal((await responseProblem(incompleteAdmin)).code, "service_unavailable");

  const wrongMethod = await handler(new Request("https://www.synthetic-shop.test/api/v1/public/consultations", {
    headers: { Host: "www.synthetic-shop.test" },
  }));
  assert.equal(wrongMethod.status, 404);
  assert.equal((await responseProblem(wrongMethod)).code, "not_found");

  const unactivatedProvider = await handler(new Request("https://www.synthetic-shop.test/api/v1/webhooks/paymob", {
    method: "POST",
    headers: { Host: "www.synthetic-shop.test" },
  }));
  assert.equal(unactivatedProvider.status, 404);
  assert.equal((await responseProblem(unactivatedProvider)).code, "not_found");
});

test("L1 composition gives every injected P3/P4/P5/P6 route one host-aware owner without crossing public and admin boundaries", async () => {
  const [p4, p5, p6, access] = await Promise.all([
    createP4SyntheticStore(),
    createP5SyntheticStore(),
    createP6SyntheticStore(),
    createSyntheticAccessFixture(),
  ]);
  try {
    const assertion = await access.issueAssertion();
    const dependencies: ApplicationCompositionDependencies = {
      admin: {
        config: TEST_ADMIN_SECURITY_INPUT,
        options: {
          assertionVerifier: access.verifier,
          csrfTokenFactory: () => CSRF_TOKEN,
          now: () => P4_NOW,
        },
      },
      p4: {
        config: TEST_P4_WORKFLOW_INPUT,
        publicDependencies: { repository: p4.repository, turnstileVerifier: acceptingTurnstileVerifier },
        adminDependencies: { repository: p4.repository },
      },
      p5: {
        config: TEST_P5_WORKFLOW_INPUT,
        publicDependencies: {
          repository: p5.repository,
          turnstileVerifier: acceptingTurnstileVerifier,
          quoteTokens: createSyntheticQuoteTokens(),
        },
        adminDependencies: { repository: p5.repository },
      },
      p6: {
        adminDependencies: { workflow: p6.workflow },
      },
    };
    const handler = createApplicationRequestHandler(foundation, dependencies);

    const consultation = await handler(publicRequest(
      "/api/v1/public/consultations",
      consultationBody(),
      "p4-l1-composed-public-00000000000000001",
    ));
    assert.equal(consultation.status, 201);

    const quote = await handler(p5PublicRequest("/api/v1/public/checkout/quote", p5QuoteBody()));
    assert.equal(quote.status, 200);

    const bootstrap = await handler(adminRequest("/api/v1/admin/bootstrap", assertion));
    assert.equal(bootstrap.status, 200);
    assert.equal(bootstrap.headers.get("Set-Cookie")?.includes("__Host-rf-csrf"), true);

    const p4Analytics = await handler(adminRequest("/api/v1/admin/analytics/workflows?from=2027-03-10&to=2027-03-10", assertion));
    assert.equal(p4Analytics.status, 200);
    const p5Analytics = await handler(adminRequest("/api/v1/admin/analytics/orders?from=2027-04-15&to=2027-04-15", assertion));
    assert.equal(p5Analytics.status, 200);

    const p6Protected = await handler(adminRequest(`/api/v1/admin/instapay/attempts/${P6_ATTEMPT_ID}/proof`));
    assert.equal(p6Protected.status, 401, "a complete P6 capability reaches the shared Access boundary before its private proof route");

    const publicHostToAdmin = await handler(new Request("https://www.synthetic-shop.test/api/v1/admin/orders", {
      headers: { Host: "www.synthetic-shop.test", "Cf-Access-Jwt-Assertion": assertion },
    }));
    assert.equal(publicHostToAdmin.status, 404);

    const adminHostToPublic = await handler(new Request("https://admin.synthetic.test/api/v1/public/consultations", {
      method: "POST",
      headers: {
        Host: "admin.synthetic.test",
        Origin: "https://admin.synthetic.test",
        "Content-Type": "application/json",
        "Idempotency-Key": "p4-l1-admin-confusion-00000000000000001",
      },
      body: JSON.stringify(consultationBody()),
    }));
    assert.equal(adminHostToPublic.status, 404);

    assert.equal(applicationRouteOwnerForRequest("GET", "/api/v1/admin/analytics/workflows"), "p4-admin");
    assert.equal(applicationRouteOwnerForRequest("GET", "/api/v1/admin/analytics/orders"), "p5-admin");
    assert.equal(applicationRouteOwnerForRequest("GET", "/api/v1/admin/analytics"), undefined);
    assert.doesNotThrow(assertApplicationRouteAuthority);
  } finally {
    await Promise.all([p4.database.close(), p5.database.close(), p6.database.close()]);
  }
});

test("L1 refuses to partially mount a synthetically supplied P4 capability without its protected dependency bundle", async () => {
  const p4 = await createP4SyntheticStore();
  try {
    const malformedDependencies = {
      p4: {
        config: TEST_P4_WORKFLOW_INPUT,
        publicDependencies: { repository: p4.repository, turnstileVerifier: acceptingTurnstileVerifier },
        adminDependencies: {} as unknown as { readonly repository: typeof p4.repository },
      },
    } as ApplicationCompositionDependencies;
    const handler = createApplicationRequestHandler(foundation, malformedDependencies);
    const response = await handler(publicRequest(
      "/api/v1/public/consultations",
      consultationBody(),
      "p4-l1-malformed-bundle-000000000000000001",
    ));

    assert.equal(response.status, 503);
    const problem = await responseProblem(response);
    assert.equal(problem.code, "service_unavailable");
    assert.equal(problem.message, "The service is not configured for this environment.");
    assert.match(problem.request_id, /^rf_[A-Za-z0-9_-]{16,96}$/);
  } finally {
    await p4.database.close();
  }
});
