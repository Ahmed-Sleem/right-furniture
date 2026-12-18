/** Multiple eligible synthetic orders for fair-admission tests; never production data or rules. */
import { validateSingleP6ProofImage } from "../../src/workflows/p6-image.js";
import { P6_RECONCILIATION_GRACE_MS } from "../../src/workflows/p6-repository.js";
import { createP6SyntheticStore, P6_ATTEMPT_ID, P6_ORDER_ID, P6_ORDER_REFERENCE, p6Png } from "./p6-fixtures.js";
export const P6_STALE_MS = 86_400_000 + P6_RECONCILIATION_GRACE_MS;
export async function reserveSyntheticProofs(store: Awaited<ReturnType<typeof createP6SyntheticStore>>, count: number) {
  const image = await validateSingleP6ProofImage([p6Png()]);
  const proofs = [];
  for (let index = 0; index < count; index++) {
    const suffix = String(index + 1).padStart(12, "0");
    const orderId = `20000000-0000-7000-8000-${suffix}`;
    const attemptId = `30000000-0000-7000-8000-${suffix}`;
    const reference = index === 0 ? P6_ORDER_REFERENCE : `RF-SYNTHETIC-REPAIR-${suffix}`;
    if (index > 0) {
      await store.database.query(`INSERT INTO orders (id, public_reference, customer_id, payment_method, payment_state, catalog_version,
        subtotal_piastres, delivery_fee_piastres, total_piastres, contact_snapshot, delivery_snapshot)
        SELECT $1, $2, customer_id, 'instapay', 'awaiting_proof', catalog_version, subtotal_piastres, delivery_fee_piastres, total_piastres,
          contact_snapshot, delivery_snapshot FROM orders WHERE id = $3;`, [orderId, reference, P6_ORDER_ID]);
      await store.database.query(`INSERT INTO payment_attempts (id, order_id, method, amount_piastres, state, manual_reference)
        SELECT $1, $2, 'instapay', amount_piastres, 'awaiting_proof', $3 FROM payment_attempts WHERE id = $4;`,
      [attemptId, orderId, `RF-SYNTHETIC-REPAIR-${suffix}`, P6_ATTEMPT_ID]);
    }
    const token = await store.workflow.issueUploadCapability(attemptId, reference);
    const verified = await store.capabilities.verify(token.capability);
    if (verified.kind !== "valid") throw new Error("Expected synthetic claims.");
    proofs.push(await store.repository.reserveProof(verified.claims, image, { orderReference: reference, idempotencyKey: `synthetic-repair-submission-${suffix}` }));
  }
  return { proofs, image };
}
