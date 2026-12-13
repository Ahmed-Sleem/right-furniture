import assert from "node:assert/strict";
import test from "node:test";

import { createNodeP4AdminHandler, createNodeP4PublicHandler } from "../src/adapters/p4-node.js";
import { handleWorkerP4PublicRequest } from "../src/adapters/p4-worker.js";
import { handleWorkerFoundationRequest } from "../src/adapters/worker.js";
import { TEST_FOUNDATION_CONFIG } from "../src/config.js";
import { validateP4WorkflowConfig } from "../src/workflows/p4-config.js";
import { createP4PublicRequestHandler } from "../src/workflows/p4-public.js";
import { normalizeEgyptianMobile, parseAppointment, parseFollowUp } from "../src/workflows/p4-validation.js";
import { ADMIN_CSRF_COOKIE, ADMIN_CSRF_HEADER } from "../src/security/admin-security.js";
import { TEST_ADMIN_SECURITY_INPUT, createSyntheticAccessFixture } from "./support/access-fixtures.js";
import {
  P4_CSRF_TOKEN,
  P4_NOW,
  TEST_P4_WORKFLOW_INPUT,
  acceptingTurnstileVerifier,
  consultationBody,
  createP4SyntheticStore,
  publicRequest,
  subscriberBody,
} from "./support/p4-fixtures.js";

const CONSULTATIONS_PATH = "/api/v1/public/consultations";
const SUBSCRIBERS_PATH = "/api/v1/public/newsletter-subscribers";

function p4Key(seed: string): string {
  return `p4-${seed.padEnd(40, "x").slice(0, 40)}`;
}

function adminRequest(
  token: string,
  path: string,
  body?: unknown,
  overrides: RequestInit = {},
): Request {
  const headers = new Headers(overrides.headers);
  if (!headers.has("Host")) headers.set("Host", TEST_ADMIN_SECURITY_INPUT.expectedAdminHost);
  if (!headers.has("Cf-Access-Jwt-Assertion")) headers.set("Cf-Access-Jwt-Assertion", token);
  if (body !== undefined) {
    if (!headers.has("Origin")) headers.set("Origin", `https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}`);
    if (!headers.has("Sec-Fetch-Site")) headers.set("Sec-Fetch-Site", "same-origin");
    if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    if (!headers.has("Cookie")) headers.set("Cookie", `${ADMIN_CSRF_COOKIE}=${P4_CSRF_TOKEN}`);
    if (!headers.has(ADMIN_CSRF_HEADER)) headers.set(ADMIN_CSRF_HEADER, P4_CSRF_TOKEN);
  }
  return new Request(`https://${TEST_ADMIN_SECURITY_INPUT.expectedAdminHost}${path}`, {
    method: body === undefined ? "GET" : "POST",
    ...overrides,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function createConsultation(handler: (request: Request) => Promise<Response>, key = p4Key("consultation")): Promise<string> {
  const response = await handler(publicRequest(CONSULTATIONS_PATH, consultationBody(), key));
  assert.equal(response.status, 201);
  const body = await response.json() as { data: { reference: string; status: string } };
  assert.equal(body.data.status, "requested");
  return body.data.reference;
}

test("P4 validates local-only workflow config and canonical Egyptian mobiles", () => {
  const config = validateP4WorkflowConfig(TEST_P4_WORKFLOW_INPUT);
  assert.equal(config.expectedPublicOrigin, "https://www.synthetic-shop.test");
  assert.equal(config.allowedProductIds.has("right-sofa"), true);
  assert.equal(normalizeEgyptianMobile("٠١٠ ١٢٣٤-٥٦٧٨"), "+201012345678");
  assert.equal(normalizeEgyptianMobile("201112345678"), "+201112345678");
  assert.throws(() => normalizeEgyptianMobile("+01012345678"), /supported Egyptian mobile form/);
  assert.throws(() => normalizeEgyptianMobile("+971501234567"), /supported Egyptian mobile form/);
  assert.throws(
    () => validateP4WorkflowConfig({ ...TEST_P4_WORKFLOW_INPUT, consultationTurnstileAction: "same_action", newsletterTurnstileAction: "same_action" }),
    /distinct Turnstile actions/,
  );
});

test("P4 rejects calendar-normalized timestamps rather than silently scheduling a different instant", () => {
  for (const invalid of ["2027-02-30T10:00:00+02:00", "2027-04-31T10:00:00+02:00", "2027-01-01T24:00:00+02:00"]) {
    assert.throws(
      () => parseFollowUp({ expected_revision: 0, follow_up_at: invalid }, P4_NOW),
      /valid future instant/,
    );
    assert.throws(
      () => parseAppointment({ expected_revision: 0, starts_at: invalid, time_zone: "Africa/Cairo" }, P4_NOW),
      /valid future instant/,
    );
  }
});

test("P4 public Custom request is bounded, exact-origin, Turnstile-gated, idempotent, and never books", async () => {
  const store = await createP4SyntheticStore();
  try {
    const handler = createNodeP4PublicHandler(TEST_P4_WORKFLOW_INPUT, {
      repository: store.repository,
      turnstileVerifier: acceptingTurnstileVerifier,
    });
    const first = await handler(publicRequest(CONSULTATIONS_PATH, consultationBody({
      primary_mobile: "٠١٠ ١٢٣٤ ٥٦٧٨",
      status: "booked",
      appointment_at: "2027-03-12T14:00:00+02:00",
    }), p4Key("consultation-first")));
    assert.equal(first.status, 400, "public fields outside the strict schema cannot create or book a call");

    const created = await handler(publicRequest(CONSULTATIONS_PATH, consultationBody(), p4Key("consultation-created")));
    assert.equal(created.status, 201);
    assert.equal(created.headers.get("Cache-Control"), "no-store");
    assert.equal(created.headers.get("X-Content-Type-Options"), "nosniff");
    const createdBody = await created.json() as { data: { reference: string; status: string }; request_id: string };
    assert.equal(createdBody.data.status, "requested");
    assert.equal(JSON.stringify(createdBody).includes("Synthetic Customer"), false);
    assert.equal(JSON.stringify(createdBody).includes("+201012345678"), false);

    const replay = await handler(publicRequest(CONSULTATIONS_PATH, consultationBody(), p4Key("consultation-created")));
    assert.equal(replay.status, 200);
    const replayBody = await replay.json() as { data: { reference: string; status: string } };
    assert.deepEqual(replayBody.data, createdBody.data);

    const concurrentKey = p4Key("consultation-concurrent");
    const concurrent = await Promise.all([
      handler(publicRequest(CONSULTATIONS_PATH, consultationBody(), concurrentKey)),
      handler(publicRequest(CONSULTATIONS_PATH, consultationBody(), concurrentKey)),
    ]);
    assert.deepEqual(concurrent.map((response) => response.status).sort(), [200, 201]);
    const concurrentBodies = await Promise.all(concurrent.map(async (response) => await response.json() as { data: { reference: string } }));
    const firstConcurrent = concurrentBodies[0];
    const secondConcurrent = concurrentBodies[1];
    if (firstConcurrent === undefined || secondConcurrent === undefined) {
      throw new Error("P4 concurrency fixture did not produce both responses.");
    }
    assert.equal(firstConcurrent.data.reference, secondConcurrent.data.reference);

    const conflict = await handler(publicRequest(CONSULTATIONS_PATH, consultationBody({ name: "Different Customer" }), p4Key("consultation-created")));
    assert.equal(conflict.status, 409);

    const directHost = await handler(new Request("https://worker.synthetic.test/api/v1/public/consultations", {
      method: "POST",
      headers: {
        Host: "worker.synthetic.test",
        Origin: "https://worker.synthetic.test",
        "Content-Type": "application/json",
        "Idempotency-Key": p4Key("direct-host"),
      },
      body: JSON.stringify(consultationBody()),
    }));
    assert.equal(directHost.status, 404);

    const badOrigin = await handler(publicRequest(CONSULTATIONS_PATH, consultationBody(), p4Key("bad-origin"), {
      headers: { Origin: "https://evil.synthetic.test" },
    }));
    assert.equal(badOrigin.status, 404);

    const wrongTurnstile = createP4PublicRequestHandler(TEST_P4_WORKFLOW_INPUT, {
      repository: store.repository,
      turnstileVerifier: {
        async verify() {
          return { success: true, action: "newsletter_subscribe", hostname: "www.synthetic-shop.test" };
        },
      },
    });
    const wrongAction = await wrongTurnstile(publicRequest(CONSULTATIONS_PATH, consultationBody(), p4Key("bad-action")));
    assert.equal(wrongAction.status, 422);
    const wrongHostname = createP4PublicRequestHandler(TEST_P4_WORKFLOW_INPUT, {
      repository: store.repository,
      turnstileVerifier: {
        async verify(input) {
          return { success: true, action: input.expectedAction, hostname: "other.synthetic-shop.test" };
        },
      },
    });
    assert.equal((await wrongHostname(publicRequest(CONSULTATIONS_PATH, consultationBody(), p4Key("bad-hostname")))).status, 422);

    const oversized = await handler(publicRequest(CONSULTATIONS_PATH, consultationBody({ name: "A".repeat(5_000) }), p4Key("oversized")));
    assert.equal(oversized.status, 400);

    const stored = await store.repository.listConsultations(10, undefined);
    assert.equal(stored.items.length, 2, "near-concurrent retries persist one request for their shared idempotency key");
    assert.deepEqual(stored.items.map((consultation) => consultation.lifecycle), ["requested", "requested"]);
    const linkedCustomers = await store.database.query<{ count: string }>("SELECT count(*)::text AS count FROM customers;");
    assert.equal(linkedCustomers.rows[0]?.count, "1", "canonical primary mobile is the only automatic customer link");
  } finally {
    await store.database.close();
  }
});

test("P4 newsletter preserves mobile-only dedupe/source/copy version and admits no campaign route", async () => {
  const store = await createP4SyntheticStore();
  try {
    const handler = createNodeP4PublicHandler(TEST_P4_WORKFLOW_INPUT, {
      repository: store.repository,
      turnstileVerifier: acceptingTurnstileVerifier,
    });
    const first = await handler(publicRequest(SUBSCRIBERS_PATH, subscriberBody(), p4Key("subscriber-first")));
    assert.equal(first.status, 201);
    assert.deepEqual((await first.json() as { data: unknown }).data, { status: "submitted" });
    const duplicate = await handler(publicRequest(SUBSCRIBERS_PATH, subscriberBody({ primary_mobile: "011 1234 5678" }), p4Key("subscriber-second")));
    assert.equal(duplicate.status, 201);
    assert.deepEqual((await duplicate.json() as { data: unknown }).data, { status: "updated" });
    const subscribers = await store.repository.searchSubscribers("2011", 10, undefined);
    assert.equal(subscribers.items.length, 1);
    assert.equal(subscribers.items[0]?.primaryMobile, "+201112345678");
    assert.equal(subscribers.items[0]?.submitCount, 2);
    assert.equal(subscribers.items[0]?.source, "site_newsletter");
    assert.equal(subscribers.items[0]?.displayedCopyVersion, "newsletter_v1");
    assert.equal((await handler(publicRequest(SUBSCRIBERS_PATH, subscriberBody({ primary_mobile: "012 1234 5678" }), p4Key("subscriber-third")))).status, 201);
    const firstPage = await store.repository.searchSubscribers(undefined, 1, undefined);
    assert.equal(firstPage.items.length, 1);
    assert.notEqual(firstPage.nextCursor, undefined);
    const secondPage = await store.repository.searchSubscribers(undefined, 1, firstPage.nextCursor);
    assert.equal(secondPage.items.length, 1);
    assert.notEqual(secondPage.items[0]?.id, firstPage.items[0]?.id);
    const campaign = await handler(new Request(`https://${TEST_P4_WORKFLOW_INPUT.expectedPublicHost}/api/v1/public/newsletter-subscribers/send`, {
      method: "POST",
      headers: { Host: TEST_P4_WORKFLOW_INPUT.expectedPublicHost },
    }));
    assert.equal(campaign.status, 404);
  } finally {
    await store.database.close();
  }
});

test("P4 protected staff workflow requires P3 identity/CSRF, books only through Cairo appointment, restores follow-up, and audits", async () => {
  const store = await createP4SyntheticStore();
  const fixture = await createSyntheticAccessFixture();
  const assertion = await fixture.issueAssertion();
  const logs: unknown[] = [];
  try {
    const publicHandler = createNodeP4PublicHandler(TEST_P4_WORKFLOW_INPUT, {
      repository: store.repository,
      turnstileVerifier: acceptingTurnstileVerifier,
    });
    await createConsultation(publicHandler);
    const createdPage = await store.repository.listConsultations(1, undefined);
    const created = createdPage.items[0];
    assert.notEqual(created, undefined);
    const consultationId = created!.id;

    const adminHandler = createNodeP4AdminHandler(
      TEST_ADMIN_SECURITY_INPUT,
      TEST_P4_WORKFLOW_INPUT,
      { repository: store.repository },
      {
        now: () => P4_NOW,
        admin: {
          assertionVerifier: fixture.verifier,
          now: () => P4_NOW,
          onSafeRequestLog: (record) => logs.push(record),
        },
      },
    );

    const invalidCsrf = await adminHandler(adminRequest(assertion, `/api/v1/admin/consultations/${consultationId}/contact`, {
      expected_revision: 0,
    }, { headers: { [ADMIN_CSRF_HEADER]: "q".repeat(32) } }));
    assert.equal(invalidCsrf.status, 403);

    const prematureBooking = await adminHandler(adminRequest(assertion, `/api/v1/admin/consultations/${consultationId}/appointments`, {
      expected_revision: 0,
      starts_at: "2027-03-12T14:00:00+02:00",
      time_zone: "Africa/Cairo",
    }));
    assert.equal(prematureBooking.status, 422);

    const contacted = await adminHandler(adminRequest(assertion, `/api/v1/admin/consultations/${consultationId}/contact`, {
      expected_revision: 0,
      note: "Reached customer",
    }));
    assert.equal(contacted.status, 200);
    assert.equal((await contacted.json() as { data: { consultation: { lifecycle: string; revision: number } } }).data.consultation.lifecycle, "contacting");

    const followUp = await adminHandler(adminRequest(assertion, `/api/v1/admin/consultations/${consultationId}/follow-up`, {
      expected_revision: 1,
      follow_up_at: "2027-03-11T12:00:00+02:00",
      note: "Agreed to continue tomorrow",
    }));
    assert.equal(followUp.status, 200);

    const booked = await adminHandler(adminRequest(assertion, `/api/v1/admin/consultations/${consultationId}/appointments`, {
      expected_revision: 2,
      starts_at: "2027-03-12T14:00:00+02:00",
      ends_at: "2027-03-12T14:30:00+02:00",
      time_zone: "Africa/Cairo",
      note: "Concrete agreed Cairo appointment",
    }));
    assert.equal(booked.status, 200);
    assert.deepEqual((await booked.json() as { data: { consultation: { lifecycle: string; revision: number } } }).data.consultation, {
      lifecycle: "booked",
      revision: 3,
      id: consultationId,
      reference: "RF-CALL-00000000000000000001",
      followUpAt: null,
      createdAt: "2027-03-10T09:00:00.000Z",
    });

    const detail = await adminHandler(adminRequest(assertion, `/api/v1/admin/consultations/${consultationId}`));
    assert.equal(detail.status, 200);
    const detailBody = await detail.json() as { data: { consultation: { appointment: { id: string; state: string } | null } } };
    assert.notEqual(detailBody.data.consultation.appointment, null);
    const appointmentId = detailBody.data.consultation.appointment!.id;

    const cancelled = await adminHandler(adminRequest(assertion, `/api/v1/admin/consultations/${consultationId}/appointments/${appointmentId}/cancel`, {
      expected_revision: 3,
      note: "Customer asked to reschedule",
    }));
    assert.equal(cancelled.status, 200);
    assert.equal((await cancelled.json() as { data: { consultation: { lifecycle: string; revision: number } } }).data.consultation.lifecycle, "follow_up");

    const stale = await adminHandler(adminRequest(assertion, `/api/v1/admin/consultations/${consultationId}/contact`, {
      expected_revision: 3,
      note: "Stale mutation",
    }));
    assert.equal(stale.status, 409);

    const rebooked = await adminHandler(adminRequest(assertion, `/api/v1/admin/consultations/${consultationId}/appointments`, {
      expected_revision: 4,
      starts_at: "2027-03-13T14:00:00+02:00",
      time_zone: "Africa/Cairo",
    }));
    assert.equal(rebooked.status, 200);
    const completed = await adminHandler(adminRequest(assertion, `/api/v1/admin/consultations/${consultationId}/complete`, {
      expected_revision: 5,
    }));
    assert.equal(completed.status, 200);
    const closed = await adminHandler(adminRequest(assertion, `/api/v1/admin/consultations/${consultationId}/close`, {
      expected_revision: 6,
      outcome: "won",
    }));
    assert.equal(closed.status, 200);
    assert.equal((await closed.json() as { data: { consultation: { lifecycle: string; revision: number } } }).data.consultation.lifecycle, "closed_won");

    const genericStatus = await adminHandler(adminRequest(assertion, `/api/v1/admin/consultations/${consultationId}/status`, {
      expected_revision: 7,
      status: "booked",
    }));
    assert.equal(genericStatus.status, 404);
    const analytics = await adminHandler(adminRequest(assertion, "/api/v1/admin/analytics/workflows?from=2027-03-10&to=2027-03-10"));
    assert.equal(analytics.status, 200);
    assert.equal((await adminHandler(adminRequest(assertion, "/api/v1/admin/analytics?from=2027-03-10&to=2027-03-10"))).status, 404, "the former ambiguous analytics path must not dispatch P4 aggregates");
    assert.equal((await adminHandler(adminRequest(assertion, "/api/v1/admin/analytics/orders?from=2027-03-10&to=2027-03-10"))).status, 404, "P4 must not answer P5 order aggregates");
    assert.deepEqual((await analytics.json() as { data: { aggregates: { consultationCounts: Record<string, number>; subscriberRecordsUpdated: number } } }).data.aggregates, {
      consultationCounts: {
        requested: 0,
        contacting: 0,
        follow_up: 0,
        booked: 0,
        completed: 0,
        closed_won: 1,
        closed_lost: 0,
      },
      subscriberRecordsUpdated: 0,
    });
    assert.equal(JSON.stringify(logs).includes(assertion), false);
    assert.equal(JSON.stringify(logs).includes("Synthetic Customer"), false);
    assert.equal(JSON.stringify(logs).includes("+201012345678"), false);

    const audit = await store.database.query<{ action: string }>("SELECT action FROM audit_events ORDER BY created_at, id;");
    assert.deepEqual(audit.rows.map((entry) => entry.action), [
      "consultation_requested",
      "consultation_contacted",
      "consultation_follow_up_scheduled",
      "consultation_appointment_booked",
      "consultation_appointment_cancelled",
      "consultation_appointment_booked",
      "consultation_completed",
      "consultation_closed_won",
    ]);
  } finally {
    await store.database.close();
  }
});

test("P4 subscriber search/export is Access-protected, range-constrained, formula-safe, and bounded", async () => {
  const config = { ...TEST_P4_WORKFLOW_INPUT, subscriberExportMaxRows: 1 };
  const store = await createP4SyntheticStore(config);
  const fixture = await createSyntheticAccessFixture();
  const assertion = await fixture.issueAssertion();
  try {
    const publicHandler = createNodeP4PublicHandler(config, { repository: store.repository, turnstileVerifier: acceptingTurnstileVerifier });
    assert.equal((await publicHandler(publicRequest(SUBSCRIBERS_PATH, subscriberBody(), p4Key("export-one")))).status, 201);
    assert.equal((await publicHandler(publicRequest(SUBSCRIBERS_PATH, subscriberBody({ primary_mobile: "012 1234 5678" }), p4Key("export-two")))).status, 201);
    await store.database.query("UPDATE phone_list_subscribers SET last_submitted_at = '2027-03-09T09:00:00.000Z' WHERE primary_mobile_e164 = '+201112345678';");
    const adminHandler = createNodeP4AdminHandler(TEST_ADMIN_SECURITY_INPUT, config, { repository: store.repository }, {
      admin: { assertionVerifier: fixture.verifier },
      now: () => P4_NOW,
    });
    const search = await adminHandler(adminRequest(assertion, "/api/v1/admin/subscribers?query=2011&limit=10"));
    assert.equal(search.status, 200);
    assert.equal((await search.json() as { data: { subscribers: readonly unknown[] } }).data.subscribers.length, 1);
    const invalidCursor = await adminHandler(adminRequest(assertion, "/api/v1/admin/subscribers?cursor=not-an-opaque-cursor"));
    assert.equal(invalidCursor.status, 400);

    const tooLarge = await adminHandler(adminRequest(assertion, "/api/v1/admin/subscribers/export.csv?from=2027-03-01&to=2027-03-31"));
    assert.equal(tooLarge.status, 422);
    const sourceBound = await adminHandler(adminRequest(assertion, "/api/v1/admin/subscribers/export.csv?from=2027-03-01&to=2027-03-31&source=site_newsletter"));
    assert.equal(sourceBound.status, 422, "source does not silently truncate a too-large export");

    const narrowed = await adminHandler(adminRequest(assertion, "/api/v1/admin/subscribers/export.csv?from=2027-03-10&to=2027-03-10&source=site_newsletter"));
    assert.equal(narrowed.status, 200);
    assert.equal(narrowed.headers.get("Cache-Control"), "no-store");
    assert.equal(narrowed.headers.get("Content-Type"), "text/csv; charset=utf-8");
    assert.match(await narrowed.text(), /"'\+201212345678"/, "CSV hardens formula-like mobile cells");
    const invalidRange = await adminHandler(adminRequest(assertion, "/api/v1/admin/subscribers/export.csv?from=2027-01-01&to=2027-03-31"));
    assert.equal(invalidRange.status, 400);
  } finally {
    await store.database.close();
  }
});

test("P4 Node/Worker seams agree and the default composition safely withholds P4 without an injected bundle", async () => {
  const nodeStore = await createP4SyntheticStore();
  const workerStore = await createP4SyntheticStore();
  try {
    const node = createNodeP4PublicHandler(TEST_P4_WORKFLOW_INPUT, {
      repository: nodeStore.repository,
      turnstileVerifier: acceptingTurnstileVerifier,
    });
    const request = publicRequest(CONSULTATIONS_PATH, consultationBody(), p4Key("adapter-parity"), {
      headers: { "X-Request-ID": "rf_p4adapterparity123" },
    });
    const nodeResponse = await node(request.clone());
    const workerResponse = await handleWorkerP4PublicRequest(request.clone(), TEST_P4_WORKFLOW_INPUT, {
      repository: workerStore.repository,
      turnstileVerifier: acceptingTurnstileVerifier,
    });
    assert.equal(nodeResponse.status, 201);
    assert.equal(workerResponse.status, 201);
    assert.deepEqual(await nodeResponse.json(), await workerResponse.json());

    const publicFoundation = await handleWorkerFoundationRequest(
      publicRequest(CONSULTATIONS_PATH, consultationBody(), p4Key("foundation-unmounted")),
      TEST_FOUNDATION_CONFIG,
    );
    assert.equal(publicFoundation.status, 503);
    assert.equal((await publicFoundation.json() as { error: { code: string } }).error.code, "service_unavailable");
  } finally {
    await nodeStore.database.close();
    await workerStore.database.close();
  }
});
