/** Reuses real native business schema/order/signer and synthetic signed staff auth. No real provider/phone/hosted evidence. */
import { createNoFileReviewFixture, NO_FILE_TARGET } from "./no-file-review-fixture.js";
import { createTelegramReceiptStaffRequestHandler } from "../../src/workflows/telegram-receipt-staff-http.js";
import { createD1TelegramStaffSession } from "../../src/adapters/d1-telegram-staff-port.js";
import { withD1BusinessRequest } from "../../src/adapters/d1-business-request.js";
import { D1TelegramReceiptWorkflow } from "../../src/parallel/agent-a-d1/telegram-receipt.js";
import { D1OrderRepository } from "../../src/parallel/agent-a-d1/orders.js";
import { TEST_ADMIN_SECURITY_INPUT } from "./access-fixtures.js";
export async function createStaffReceiptFixture() {
  const f = await createNoFileReviewFixture(); let sessions = 0, admissions = 0, sends = 0;
  const control = { allowed: true };
  const handler = createTelegramReceiptStaffRequestHandler(TEST_ADMIN_SECURITY_INPUT, {
    admission: { async consume() { admissions++; return control.allowed; } },
    withWorkflow: createD1TelegramStaffSession((signal, work) => withD1BusinessRequest(f.db, signal, async db => {
      sessions++;
      const orders = new D1OrderRepository(db, f.config, { now: f.now });
      const workflow = new D1TelegramReceiptWorkflow(db, f.capabilities, orders, NO_FILE_TARGET, { destination: NO_FILE_TARGET.destination,
        async sendText() { sends++; return { kind: "accepted", messageId: 81 }; }, async sendDocument() { sends++; return { kind: "accepted", messageId: 82, fileId: "synthetic-private-provider-file" }; } }, f.now);
      return await work(workflow);
    })),
  }, f.admin);
  return { ...f, handler, control, sessions: () => sessions, admissions: () => admissions, sends: () => sends };
}
