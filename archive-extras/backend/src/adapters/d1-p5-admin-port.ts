/** Structural native staff port: reuse the existing HTTP/domain vocabulary, never translate SQL or invent mutation rules. */
import { D1DomainError } from "../parallel/agent-a-d1/errors.js";
import type { D1OrderRepository } from "../parallel/agent-a-d1/orders.js";
import { P5DomainError } from "../workflows/p5-repository.js";
import { P4ValidationError } from "../workflows/p4-validation.js";
import type { P5AdminRepository } from "../workflows/p5-admin.js";

async function operation<Value>(work: () => Promise<Value>): Promise<Value> {
  try { return await work(); }
  catch (error) {
    if (error instanceof D1DomainError) switch (error.code) {
      case "invalid_submission": throw new P4ValidationError("The native staff input is invalid.");
      case "not_found": case "revision_conflict": case "invalid_transition": case "idempotency_conflict":
      case "quote_stale": case "payment_method_unavailable": case "invalid_catalog_line":
        throw new P5DomainError(error.code);
    }
    throw new P5DomainError("service_unavailable");
  }
}
export function createD1P5AdminPort(repository: Pick<D1OrderRepository, keyof P5AdminRepository>): P5AdminRepository {
  return Object.freeze({
    listOrders: (...args) => operation(() => repository.listOrders(...args)),
    getOrder: (...args) => operation(() => repository.getOrder(...args)),
    contactOrder: (...args) => operation(() => repository.contactOrder(...args)),
    confirmOrder: (...args) => operation(() => repository.confirmOrder(...args)),
    completeOrder: (...args) => operation(() => repository.completeOrder(...args)),
    cancelOrder: (...args) => operation(() => repository.cancelOrder(...args)),
    confirmCodCollection: (...args) => operation(() => repository.confirmCodCollection(...args)),
    listCustomers: (...args) => operation(() => repository.listCustomers(...args)),
    getCustomer: (...args) => operation(() => repository.getCustomer(...args)),
    aggregateOrders: (...args) => operation(() => repository.aggregateOrders(...args)),
  });
}
