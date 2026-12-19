/** Structural native staff port: reuse the existing HTTP/domain vocabulary, never translate SQL or invent mutation rules. */
import type { D1OrderRepository } from "../parallel/agent-a-d1/orders.js";
import { d1P5Operation } from "./d1-p5-operation.js";
import type { P5AdminRepository } from "../workflows/p5-admin.js";

export function createD1P5AdminPort(repository: Pick<D1OrderRepository, keyof P5AdminRepository>): P5AdminRepository {
  return Object.freeze({
    listOrders: (...args) => d1P5Operation(() => repository.listOrders(...args)),
    getOrder: (...args) => d1P5Operation(() => repository.getOrder(...args)),
    contactOrder: (...args) => d1P5Operation(() => repository.contactOrder(...args)),
    confirmOrder: (...args) => d1P5Operation(() => repository.confirmOrder(...args)),
    completeOrder: (...args) => d1P5Operation(() => repository.completeOrder(...args)),
    cancelOrder: (...args) => d1P5Operation(() => repository.cancelOrder(...args)),
    confirmCodCollection: (...args) => d1P5Operation(() => repository.confirmCodCollection(...args)),
    listCustomers: (...args) => d1P5Operation(() => repository.listCustomers(...args)),
    getCustomer: (...args) => d1P5Operation(() => repository.getCustomer(...args)),
    aggregateOrders: (...args) => d1P5Operation(() => repository.aggregateOrders(...args)),
  });
}
