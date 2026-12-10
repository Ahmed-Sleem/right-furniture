import assert from "node:assert/strict";
import test from "node:test";

import {
  createSafeAdminAuditLogRecord,
  createSafeAdminRequestLogRecord,
  writeSafeAdminLogRecord,
  type SafeAdminLogRecord,
} from "../src/security/admin-logging.js";

test("L2 safe request/audit records are correlation-linked and reject secret or PII-shaped free text", async () => {
  const request = new Request("https://admin.synthetic-shop.test/api/v1/admin/orders/opaque-order?email=customer%40example.test", {
    method: "PATCH",
    headers: {
      "Authorization": "Bearer synthetic-assertion",
      "Cookie": "session=synthetic-cookie",
      "Cf-Access-Jwt-Assertion": "synthetic-access-jwt",
    },
  });
  const requestRecord = createSafeAdminRequestLogRecord({
    request,
    requestId: "rf_logging_request_01",
    status: 403,
    durationMs: -2.8,
    actor: { actorId: "staff_opaque_01", capability: "staff" },
    errorCategory: "access_denied",
  });
  const auditRecord = createSafeAdminAuditLogRecord({
    requestId: "rf_logging_request_01",
    actor: { actorId: "staff_opaque_01", capability: "staff" },
    action: "payment_confirmed",
    subjectType: "payment_attempt",
    subjectId: "opaque_attempt_01",
    outcome: "accepted",
  });

  assert.deepEqual(requestRecord, {
    requestId: "rf_logging_request_01",
    route: "/api/v1/admin/orders/opaque-order",
    method: "PATCH",
    status: 403,
    durationMs: 0,
    actorId: "staff_opaque_01",
    errorCategory: "access_denied",
  });
  assert.deepEqual(auditRecord, {
    requestId: "rf_logging_request_01",
    actorId: "staff_opaque_01",
    action: "payment_confirmed",
    subjectType: "payment_attempt",
    subjectId: "opaque_attempt_01",
    outcome: "accepted",
  });
  const serialized = JSON.stringify([requestRecord, auditRecord]);
  for (const forbidden of ["customer@example.test", "synthetic-assertion", "synthetic-cookie", "synthetic-access-jwt"]) {
    assert.equal(serialized.includes(forbidden), false);
  }

  const records: SafeAdminLogRecord[] = [];
  await writeSafeAdminLogRecord({ write(record): void { records.push(record); } }, auditRecord);
  assert.deepEqual(records, [auditRecord]);

  for (const unsafe of ["customer@example.test", "+201222290290", "payment reason", "<script>"]) {
    assert.throws(
      () => createSafeAdminAuditLogRecord({
        requestId: "rf_logging_request_01",
        actor: { actorId: "staff_opaque_01", capability: "staff" },
        action: unsafe,
        subjectType: "payment_attempt",
        subjectId: "opaque_attempt_01",
        outcome: "accepted",
      }),
      /bounded opaque token/,
    );
  }
});
