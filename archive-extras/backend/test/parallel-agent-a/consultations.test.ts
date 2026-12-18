/** Real local Miniflare/D1 tests for native Agent A P4 commands. */
import assert from "node:assert/strict";
import test from "node:test";
import { createD1Fixture, duplicateRows } from "../support/d1.js";
import { D1ConsultationRepository } from "../../src/parallel/agent-a-d1/consultations.js";
import type { D1DatabaseLike } from "../../src/parallel/agent-a-d1/binding.js";
import { validateP4WorkflowConfig, type P4WorkflowConfigInput } from "../../src/workflows/p4-config.js";
import { parseAppointment, parseFollowUp, type P4ConsultationSubmission, type P4SubscriberSubmission } from "../../src/workflows/p4-validation.js";

const NOW = Date.parse("2027-03-10T09:00:00.000Z");
const DAY = 86_400_000;
const CONFIG_INPUT: P4WorkflowConfigInput = {
  expectedPublicHost: "www.synthetic-shop.test", expectedTurnstileHostname: "www.synthetic-shop.test",
  consultationTurnstileAction: "consultation_request", newsletterTurnstileAction: "newsletter_subscribe",
  allowedProductIds: ["right-sofa"], allowedSubscriberSources: ["site_newsletter"],
  allowedSubscriberCopyVersions: ["newsletter_v1"], publicBodyLimitBytes: 4096,
  idempotencyTtlSeconds: 86_400, subscriberExportMaxRows: 100, subscriberExportMaxDays: 31,
};
const CONTEXT = { actorId: "staff:synthetic", requestId: `rf_${"b".repeat(32)}` };

function sequenceFactory(): () => string {
  let sequence = 0;
  return () => `20000000-0000-7000-8000-${String(++sequence).padStart(12, "0")}`;
}
function referenceFactory(): () => string {
  let sequence = 0;
  return () => `RF-CALL-${String(++sequence).padStart(20, "0")}`;
}
function repository(db: D1DatabaseLike, configInput: P4WorkflowConfigInput = CONFIG_INPUT) {
  return new D1ConsultationRepository(db, validateP4WorkflowConfig(configInput), {
    now: () => NOW, idFactory: sequenceFactory(), publicReferenceFactory: referenceFactory(),
  });
}
const consultation: P4ConsultationSubmission = {
  name: "Synthetic Customer", primaryMobile: "010 1234 5678", source: "custom_spaces", productId: "right-sofa",
};
const subscriber: P4SubscriberSubmission = {
  primaryMobile: "011 1234 5678", source: "site_newsletter", displayedCopyVersion: "newsletter_v1",
};
const key = (seed: string) => `p4-native-${seed}-${"k".repeat(32)}`;

test("native D1 P4 public creation and subscriber upsert are atomic and replay-safe", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    const first = await repo.createConsultation(consultation, key("consultation"), CONTEXT.requestId);
    assert.equal(first.replayed, false);
    assert.deepEqual(await repo.createConsultation(consultation, key("consultation"), CONTEXT.requestId), { ...first, replayed: true });
    await assert.rejects(
      () => repo.createConsultation({ ...consultation, name: "Different Customer" }, key("consultation"), CONTEXT.requestId),
      (error: unknown) => (error as { code?: string }).code === "idempotency_conflict",
    );
    assert.equal((await db.prepare("SELECT count(*) AS n FROM consultation_requests").first())!.n, 1);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM consultation_activities").first())!.n, 1);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM audit_events").first())!.n, 1);
    const subscriberFirst = await repo.submitSubscriber(subscriber, key("subscriber-one"), CONTEXT.requestId);
    assert.deepEqual(subscriberFirst, { status: "submitted", replayed: false });
    const subscriberSecond = await repo.submitSubscriber(subscriber, key("subscriber-two"), CONTEXT.requestId);
    assert.deepEqual(subscriberSecond, { status: "updated", replayed: false });
    assert.deepEqual(await repo.submitSubscriber(subscriber, key("subscriber-two"), CONTEXT.requestId), { status: "updated", replayed: true });
    await repo.submitSubscriber(subscriber, key("subscriber-three"), CONTEXT.requestId);
    assert.deepEqual(await repo.submitSubscriber(subscriber, key("subscriber-two"), CONTEXT.requestId), { status: "updated", replayed: true });
    assert.equal((await db.prepare("SELECT submit_count FROM phone_list_subscribers").first())!.submit_count, 3);
    const found = await repo.searchSubscribers("2011", 10, undefined);
    assert.equal(found.items.length, 1);
    assert.equal(found.items[0]!.submitCount, 3);
    const page = await repo.listConsultations(10, undefined);
    const detail = await repo.getConsultation(page.items[0]!.id);
    assert.equal(detail.submittedContact.primaryMobile, "+201012345678");
    assert.equal(detail.productId, "right-sofa");
    assert.equal(detail.activities.length, 1);
  } finally {
    await mf.dispose();
  }
});

test("native D1 P4 subscriber count overflow rolls back the claim and acknowledgement", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    await db.prepare(`INSERT INTO phone_list_subscribers(
      id, primary_mobile_e164, first_submitted_at, last_submitted_at, submit_count, source, displayed_copy_version
    ) VALUES (?, ?, ?, ?, ?, 'site_newsletter', 'newsletter_v1');`).bind(
      "20000000-0000-7000-8000-000000000099", "+201112345678", NOW, NOW, Number.MAX_SAFE_INTEGER,
    ).run();
    const repo = repository(db);
    await assert.rejects(() => repo.submitSubscriber(subscriber, key("subscriber-overflow"), CONTEXT.requestId), (error: unknown) =>
      (error as { code?: string }).code === "revision_conflict");
    assert.equal((await db.prepare("SELECT submit_count FROM phone_list_subscribers").first())!.submit_count, Number.MAX_SAFE_INTEGER);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM idempotency_keys").first())!.n, 0);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM audit_events").first())!.n, 0);
  } finally { await mf.dispose(); }
});

test("native D1 P4 staff lifecycle keeps appointment and revision transitions atomic", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    await repo.createConsultation(consultation, key("lifecycle"), CONTEXT.requestId);
    const created = (await repo.listConsultations(10, undefined)).items[0]!;
    const id = created.id;
    let current = await repo.contactConsultation(id, 0, "Calling", CONTEXT);
    assert.equal(current.lifecycle, "contacting");
    current = await repo.scheduleFollowUp(id, 1, new Date(NOW + DAY), "Follow up", CONTEXT);
    assert.equal(current.lifecycle, "follow_up");
    current = await repo.createOrRescheduleAppointment(id, 2, new Date(NOW + 2 * DAY), new Date(NOW + 2 * DAY + 3_600_000), "Book", CONTEXT);
    assert.equal(current.lifecycle, "booked");
    let detail = await repo.getConsultation(id);
    const appointmentId = detail.appointment!.id;
    current = await repo.createOrRescheduleAppointment(id, 3, new Date(NOW + 3 * DAY), undefined, "Reschedule", CONTEXT);
    assert.equal(current.lifecycle, "booked");
    current = await repo.cancelAppointment(id, appointmentId, 4, "Cancel", CONTEXT);
    assert.equal(current.lifecycle, "follow_up");
    current = await repo.createOrRescheduleAppointment(id, 5, new Date(NOW + 4 * DAY), undefined, "Book again", CONTEXT);
    assert.equal(current.lifecycle, "booked");
    current = await repo.completeConsultation(id, 6, "Done", CONTEXT);
    assert.equal(current.lifecycle, "completed");
    current = await repo.closeConsultation(id, 7, "won", "Won", CONTEXT);
    assert.equal(current.lifecycle, "closed_won");
    await assert.rejects(() => repo.contactConsultation(id, 8, "Too late", CONTEXT), (error: unknown) => (error as { code?: string }).code === "invalid_transition");
    detail = await repo.getConsultation(id);
    assert.equal(detail.revision, 8);
    assert.ok(detail.activities.length >= 8);
    const aggregates = await repo.aggregateWorkflow(new Date("2027-03-10T00:00:00.000Z"), new Date("2027-03-10T00:00:00.000Z"));
    assert.equal(aggregates.consultationCounts.closed_won, 1);
    assert.equal(aggregates.consultationCounts.requested, 0);
  } finally {
    await mf.dispose();
  }
});


test("native D1 P4 notes, revisions, keyset pages, subscriber conflicts, and export bounds fail closed", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db, { ...CONFIG_INPUT, subscriberExportMaxRows: 1 });
    const created = await repo.createConsultation(consultation, key("notes"), CONTEXT.requestId);
    const page = await repo.listConsultations(10, undefined);
    const id = page.items.find((item) => item.reference === created.reference)!.id;
    let current = await repo.addConsultationNote(id, 0, "Synthetic note", CONTEXT);
    assert.equal(current.revision, 1);
    await assert.rejects(() => repo.contactConsultation(id, 0, undefined, CONTEXT), (error: unknown) =>
      (error as { code?: string }).code === "revision_conflict");
    current = await repo.contactConsultation(id, 1, undefined, CONTEXT);
    assert.equal(current.lifecycle, "contacting");
    await assert.rejects(() => repo.scheduleFollowUp(id, 2, new Date(NOW - 1), undefined, CONTEXT), (error: unknown) =>
      (error as { code?: string }).code === "invalid_submission");
    assert.equal((await repo.getConsultation(id)).revision, 2);
    current = await repo.scheduleFollowUp(id, 2, new Date(NOW + DAY), undefined, CONTEXT);
    assert.equal(current.lifecycle, "follow_up");

    await repo.createConsultation({ ...consultation, name: "Second Synthetic Customer" }, key("page-two"), CONTEXT.requestId);
    await repo.createConsultation({ ...consultation, name: "Third Synthetic Customer" }, key("page-three"), CONTEXT.requestId);
    const firstPage = await repo.listConsultations(1, undefined);
    assert.equal(firstPage.items.length, 1); assert.ok(firstPage.nextCursor);
    const secondPage = await repo.listConsultations(1, firstPage.nextCursor);
    assert.equal(secondPage.items.length, 1); assert.ok(secondPage.nextCursor);
    const thirdPage = await repo.listConsultations(1, secondPage.nextCursor);
    assert.equal(thirdPage.items.length, 1); assert.equal(thirdPage.nextCursor, undefined);
    assert.equal(new Set([...firstPage.items, ...secondPage.items, ...thirdPage.items].map((item) => item.id)).size, 3);

    const firstSubscriber = await repo.submitSubscriber(subscriber, key("subscriber-conflict"), CONTEXT.requestId);
    assert.equal(firstSubscriber.replayed, false);
    await assert.rejects(() => repo.submitSubscriber({ ...subscriber, primaryMobile: "012 1234 5678" }, key("subscriber-conflict"), CONTEXT.requestId),
      (error: unknown) => (error as { code?: string }).code === "idempotency_conflict");
    assert.equal((await db.prepare("SELECT submit_count FROM phone_list_subscribers").first())!.submit_count, 1);
    await repo.submitSubscriber({ ...subscriber, primaryMobile: "012 1234 5678" }, key("subscriber-second"), CONTEXT.requestId);
    const day = new Date("2027-03-10T00:00:00.000Z");
    await assert.rejects(() => repo.exportSubscribers(day, day, "site_newsletter"), (error: unknown) =>
      (error as { code?: string }).code === "export_too_large");
    await assert.rejects(() => repo.exportSubscribers(day, day, "untrusted-source"), (error: unknown) =>
      (error as { code?: string }).code === "invalid_submission");
    await assert.rejects(() => repo.exportSubscribers(new Date(day.getTime() + 1), day, undefined), (error: unknown) =>
      (error as { code?: string }).code === "invalid_submission");
  } finally { await mf.dispose(); }
});

test("native D1 P4 rejects malformed submission shapes without writes", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    const malformedConsultations: unknown[] = [
      null, [], {}, { name: null, primaryMobile: null, source: "custom_spaces" },
      { ...consultation, name: undefined }, { ...consultation, source: undefined },
    ];
    for (const [index, value] of malformedConsultations.entries()) {
      await assert.rejects(() => repo.createConsultation(value as P4ConsultationSubmission, key(`malformed-${index}`), CONTEXT.requestId),
        (error: unknown) => (error as { code?: string }).code === "invalid_submission");
    }
    const malformedSubscribers: unknown[] = [
      null, [], {}, { primaryMobile: null, source: "site_newsletter", displayedCopyVersion: "newsletter_v1" },
      { ...subscriber, source: undefined }, { ...subscriber, displayedCopyVersion: undefined },
    ];
    for (const [index, value] of malformedSubscribers.entries()) {
      await assert.rejects(() => repo.submitSubscriber(value as P4SubscriberSubmission, key(`malformed-subscriber-${index}`), CONTEXT.requestId),
        (error: unknown) => (error as { code?: string }).code === "invalid_submission");
    }
    const invalidReadInputs: Array<() => Promise<unknown>> = [
      () => repo.listConsultations(10, null as never),
      () => repo.searchSubscribers({} as never, 10, undefined),
      () => repo.searchSubscribers(undefined, 10, null as never),
    ];
    for (const read of invalidReadInputs) {
      await assert.rejects(read, (error: unknown) => (error as { code?: string }).code === "invalid_submission");
    }
    for (const table of ["consultation_requests", "phone_list_subscribers", "idempotency_keys", "audit_events"]) {
      assert.equal((await db.prepare(`SELECT count(*) AS n FROM ${table}`).first())!.n, 0);
    }
  } finally { await mf.dispose(); }
});

test("native D1 P4 rejects ambiguous consultation primary-key results", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    await repo.createConsultation(consultation, key("ambiguous"), CONTEXT.requestId);
    const id = (await repo.listConsultations(10, undefined)).items[0]!.id;
    const ambiguous = new D1ConsultationRepository(duplicateRows(db), validateP4WorkflowConfig(CONFIG_INPUT));
    await assert.rejects(() => ambiguous.getConsultation(id), (error: unknown) =>
      (error as { name?: string }).name === "D1ServiceUnavailableError");
    await assert.rejects(() => ambiguous.contactConsultation(id, 0, undefined, CONTEXT), (error: unknown) =>
      (error as { name?: string }).name === "D1ServiceUnavailableError");
    assert.equal((await db.prepare("SELECT revision FROM consultation_requests WHERE id = ?").bind(id).first())!.revision, 0);
  } finally { await mf.dispose(); }
});

test("native D1 P4 consultation CAS rejects a same-timestamp competing revision", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    await repo.createConsultation(consultation, key("cas-consultation"), CONTEXT.requestId);
    const id = (await repo.listConsultations(10, undefined)).items[0]!.id;
    let armRace = false;
    const nativeDb = db as unknown as D1DatabaseLike;
    const racingDb: D1DatabaseLike = {
      prepare: (sql) => db.prepare(sql),
      batch: async (statements) => {
        if (armRace) {
          armRace = false;
          await db.prepare("UPDATE consultation_requests SET lifecycle = 'contacting', revision = 1, updated_at = ? WHERE id = ?").bind(NOW, id).run();
        }
        return await nativeDb.batch(statements);
      },
    };
    const racingRepo = new D1ConsultationRepository(racingDb, validateP4WorkflowConfig(CONFIG_INPUT), {
      now: () => NOW, idFactory: sequenceFactory(), publicReferenceFactory: referenceFactory(),
    });
    armRace = true;
    await assert.rejects(() => racingRepo.contactConsultation(id, 0, undefined, CONTEXT), (error: unknown) =>
      (error as { code?: string }).code === "revision_conflict");
    assert.equal((await db.prepare("SELECT revision FROM consultation_requests WHERE id = ?").bind(id).first())!.revision, 1);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM consultation_activities WHERE consultation_request_id = ? AND action = 'contacted'").bind(id).first())!.n, 0);
  } finally { await mf.dispose(); }
});

test("native D1 P4 appointment activity failure rolls back booking and revision together", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    await repo.createConsultation(consultation, key("appointment-fault"), CONTEXT.requestId);
    const id = (await repo.listConsultations(10, undefined)).items[0]!.id;
    await repo.contactConsultation(id, 0, undefined, CONTEXT);
    await repo.scheduleFollowUp(id, 1, new Date(NOW + DAY), undefined, CONTEXT);
    await db.prepare(`CREATE TRIGGER injected_appointment_activity_failure
      BEFORE INSERT ON consultation_activities FOR EACH ROW WHEN NEW.action = 'appointment_booked'
      BEGIN SELECT RAISE(ABORT, 'injected appointment activity failure'); END;`).run();
    const before = await db.prepare("SELECT revision, lifecycle FROM consultation_requests WHERE id = ?").bind(id).first();
    const activitiesBefore = (await db.prepare("SELECT count(*) AS n FROM consultation_activities").first())!.n;
    await assert.rejects(() => repo.createOrRescheduleAppointment(id, 2, new Date(NOW + 2 * DAY), undefined, "Book", CONTEXT));
    assert.deepEqual(await db.prepare("SELECT revision, lifecycle FROM consultation_requests WHERE id = ?").bind(id).first(), before);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM consultation_activities").first())!.n, activitiesBefore);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM consultation_appointments").first())!.n, 0);
    await db.prepare("DROP TRIGGER injected_appointment_activity_failure").run();
    const booked = await repo.createOrRescheduleAppointment(id, 2, new Date(NOW + 2 * DAY), undefined, "Book", CONTEXT);
    assert.equal(booked.lifecycle, "booked");
    assert.equal((await db.prepare("SELECT count(*) AS n FROM consultation_appointments WHERE state = 'active'").first())!.n, 1);
  } finally { await mf.dispose(); }
});

test("native D1 P4 lost closure, export, workflow aggregates, and invalid mutation bounds fail closed", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    const first = await repo.createConsultation(consultation, key("lost-closure"), CONTEXT.requestId);
    const firstId = (await repo.listConsultations(10, undefined)).items.find((item) => item.reference === first.reference)!.id;
    const closed = await repo.closeConsultation(firstId, 0, "lost", "No answer", CONTEXT);
    assert.equal(closed.lifecycle, "closed_lost");
    await repo.submitSubscriber(subscriber, key("aggregate-subscriber"), CONTEXT.requestId);
    const day = new Date("2027-03-10T00:00:00.000Z");
    const aggregates = await repo.aggregateWorkflow(day, day);
    assert.equal(aggregates.consultationCounts.closed_lost, 1);
    assert.equal(aggregates.consultationCounts.requested, 0);
    assert.equal(aggregates.subscriberRecordsUpdated, 1);
    const exported = await repo.exportSubscribers(day, day, "site_newsletter");
    assert.equal(exported.length, 1);
    assert.equal(exported[0]?.primaryMobile, "+201112345678");
    assert.deepEqual(await repo.exportSubscribers(new Date(day.getTime() + 86_400_000), new Date(day.getTime() + 86_400_000), undefined), []);

    const second = await repo.createConsultation({ ...consultation, name: "Second Synthetic Customer" }, key("invalid-book"), CONTEXT.requestId);
    const secondId = (await repo.listConsultations(10, undefined)).items.find((item) => item.reference === second.reference)!.id;
    await repo.contactConsultation(secondId, 0, undefined, CONTEXT);
    await repo.scheduleFollowUp(secondId, 1, new Date(NOW + 86_400_000), undefined, CONTEXT);
    await assert.rejects(() => repo.createOrRescheduleAppointment(secondId, 2, new Date(NOW + 2 * 86_400_000), new Date(NOW + 86_400_000), "Bad interval", CONTEXT),
      (error: unknown) => (error as { code?: string }).code === "invalid_submission");
    await assert.rejects(() => repo.addConsultationNote(secondId, 2, undefined as never, CONTEXT),
      (error: unknown) => (error as { code?: string }).code === "invalid_submission");
    assert.equal((await repo.getConsultation(secondId)).revision, 2);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM consultation_appointments").first())!.n, 0);
  } finally { await mf.dispose(); }
});

test("native D1 P4 keeps public requests unbooked and updates canonical subscriber source and copy versions", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const config = {
      ...CONFIG_INPUT,
      allowedSubscriberSources: ["site_newsletter", "product_page"],
      allowedSubscriberCopyVersions: ["newsletter_v1", "newsletter_v2"],
    };
    const repo = repository(db, config);
    const created = await repo.createConsultation(consultation, key("unbooked"), CONTEXT.requestId);
    assert.equal(created.status, "requested");
    const createdId = (await repo.listConsultations(10, undefined)).items.find((item) => item.reference === created.reference)!.id;
    const detail = await repo.getConsultation(createdId);
    assert.equal(detail.lifecycle, "requested");
    assert.equal(detail.appointment, null);
    assert.equal(detail.activities.length, 1);

    await repo.submitSubscriber(subscriber, key("subscriber-source-first"), CONTEXT.requestId);
    const laterRepo = new D1ConsultationRepository(db, validateP4WorkflowConfig(config), {
      now: () => NOW + DAY, idFactory: sequenceFactory(), publicReferenceFactory: referenceFactory(),
    });
    const updated = await laterRepo.submitSubscriber({
      ...subscriber, primaryMobile: "٠١١ ١٢٣٤-٥٦٧٨", source: "product_page", displayedCopyVersion: "newsletter_v2",
    }, key("subscriber-source-second"), CONTEXT.requestId);
    assert.deepEqual(updated, { status: "updated", replayed: false });
    const found = await laterRepo.searchSubscribers("2011", 10, undefined);
    assert.equal(found.items.length, 1);
    assert.equal(found.items[0]?.primaryMobile, "+201112345678");
    assert.equal(found.items[0]?.submitCount, 2);
    assert.equal(found.items[0]?.source, "product_page");
    assert.equal(found.items[0]?.displayedCopyVersion, "newsletter_v2");
    assert.equal(Date.parse(found.items[0]!.firstSubmittedAt), NOW);
    assert.equal(Date.parse(found.items[0]!.lastSubmittedAt), NOW + DAY);

    const tables = ["phone_list_subscribers", "idempotency_keys", "audit_events"] as const;
    const counts = async () => Object.fromEntries(await Promise.all(tables.map(async (table) => [
      table, (await db.prepare(`SELECT count(*) AS n FROM ${table}`).first())!.n,
    ])));
    const before = await counts();
    for (const [index, value] of [
      { ...subscriber, source: "untrusted-source" },
      { ...subscriber, displayedCopyVersion: "untrusted-copy" },
    ].entries()) {
      await assert.rejects(() => laterRepo.submitSubscriber(value, key(`invalid-subscriber-source-${index}`), CONTEXT.requestId),
        (error: unknown) => (error as { code?: string }).code === "invalid_transition");
      assert.deepEqual(await counts(), before);
    }
  } finally { await mf.dispose(); }
});

test("native D1 P4 rejects calendar-normalized staff instants without scheduling drift", async () => {
  for (const invalid of ["2027-02-30T10:00:00+02:00", "2027-04-31T10:00:00+02:00", "2027-01-01T24:00:00+02:00"]) {
    assert.throws(() => parseFollowUp({ expected_revision: 0, follow_up_at: invalid }, NOW), /valid future instant/);
    assert.throws(() => parseAppointment({ expected_revision: 0, starts_at: invalid, time_zone: "Africa/Cairo" }, NOW),
      /valid future instant/);
  }
  const { mf, db } = await createD1Fixture();
  try {
    const repo = repository(db);
    const before = await db.prepare("SELECT count(*) AS n FROM consultation_requests").first();
    await assert.rejects(() => repo.scheduleFollowUp("20000000-0000-7000-8000-000000000100", 0, new Date("invalid"), undefined, CONTEXT),
      (error: unknown) => (error as { code?: string }).code === "invalid_submission");
    assert.deepEqual(await db.prepare("SELECT count(*) AS n FROM consultation_requests").first(), before);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM consultation_activities").first())!.n, 0);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM audit_events").first())!.n, 0);
  } finally { await mf.dispose(); }
});

test("native D1 P4 subscriber export enforces exact day/source and bounded row results", async () => {
  const { mf, db } = await createD1Fixture();
  try {
    const config = {
      ...CONFIG_INPUT, allowedSubscriberSources: ["site_newsletter", "product_page"], subscriberExportMaxRows: 1,
    };
    const repo = repository(db, config);
    await repo.submitSubscriber(subscriber, key("export-first"), CONTEXT.requestId);
    await repo.submitSubscriber({ ...subscriber, primaryMobile: "012 1234 5678", source: "product_page" }, key("export-second"), CONTEXT.requestId);
    const day = new Date("2027-03-10T00:00:00.000Z");
    await assert.rejects(() => repo.exportSubscribers(day, day, undefined),
      (error: unknown) => (error as { code?: string }).code === "export_too_large");
    const narrowed = await repo.exportSubscribers(day, day, "product_page");
    assert.equal(narrowed.length, 1);
    assert.equal(narrowed[0]?.primaryMobile, "+201212345678");
    await assert.rejects(() => repo.exportSubscribers(day, new Date("2027-03-09T00:00:00.000Z"), undefined),
      (error: unknown) => (error as { code?: string }).code === "invalid_submission");
    await assert.rejects(() => repo.exportSubscribers(day, day, "untrusted-source"),
      (error: unknown) => (error as { code?: string }).code === "invalid_submission");
  } finally { await mf.dispose(); }
});
