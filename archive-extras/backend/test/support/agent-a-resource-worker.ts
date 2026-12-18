/** Test-only Worker entry for measuring the real native maximum-order command. */
import { D1OrderRepository } from "../../src/parallel/agent-a-d1/orders.js";
import type { D1DatabaseLike, D1PreparedStatementLike } from "../../src/parallel/agent-a-d1/binding.js";
import { validateP5WorkflowConfig, type P5WorkflowConfigInput } from "../../src/workflows/p5-config.js";
import type { P5OrderSubmission } from "../../src/workflows/p5-validation.js";
import type { P5VerifiedQuote } from "../../src/workflows/p5-quote-token.js";

const NOW = Date.parse("2027-09-01T09:00:00.000Z");
let workerSequence = 0;
const products = Array.from({ length: 30 }, (_, index) => ({
  id: `product-${index + 1}`, label: `Product ${index + 1}`,
  variants: [{ id: "standard", label: "Standard", unitPricePiastres: 100_000 + index }],
}));
const CONFIG: P5WorkflowConfigInput = {
  expectedPublicHost: "www.synthetic-shop.test", expectedTurnstileHostname: "www.synthetic-shop.test",
  orderTurnstileAction: "checkout_order", publicBodyLimitBytes: 16_384, idempotencyTtlSeconds: 86_400,
  quoteTtlSeconds: 300, orderListMaxLimit: 50, aggregateMaxDays: 31, cardPaymentMode: "disabled",
  catalog: { version: "completion-catalog-v1", deliveryFeePiastres: 100_000, products },
};
interface Env { readonly BUSINESS: D1DatabaseLike }
interface CreateBody {
  readonly action: "create";
  readonly submission: P5OrderSubmission;
  readonly verifiedQuote: P5VerifiedQuote;
  readonly key: string;
  readonly requestId: string;
}
interface DetailBody { readonly action: "detail"; readonly orderId: string }

function counting(database: D1DatabaseLike) {
  const stats = { batches: 0, statements: 0, queries: 0, maxBindings: 0, totalBindings: 0 };
  const rawStatements = new WeakMap<D1PreparedStatementLike, D1PreparedStatementLike>();
  const wrap = (statement: D1PreparedStatementLike): D1PreparedStatementLike => {
    const wrapped: D1PreparedStatementLike = {
      bind(...values) {
        stats.maxBindings = Math.max(stats.maxBindings, values.length);
        stats.totalBindings += values.length;
        const bound = statement.bind(...values);
        rawStatements.set(bound, bound);
        return wrap(bound);
      },
      all: () => { stats.queries += 1; return statement.all(); },
      run: () => { stats.queries += 1; return statement.run(); },
    };
    rawStatements.set(wrapped, statement);
    return wrapped;
  };
  return {
    stats,
    db: {
      prepare: (sql: string) => wrap(database.prepare(sql)),
      batch: (statements: readonly D1PreparedStatementLike[]) => {
        stats.batches += 1;
        stats.statements += statements.length;
        stats.queries += statements.length;
        return database.batch(statements.map((statement) => rawStatements.get(statement) ?? statement));
      },
    } satisfies D1DatabaseLike,
  };
}

function repository(database: D1DatabaseLike) {
  let ids = 0;
  let references = 0;
  const instance = ++workerSequence;
  return new D1OrderRepository(database, validateP5WorkflowConfig(CONFIG), {
    now: () => NOW,
    idFactory: () => `70000000-0000-7000-8000-${String(instance * 1000 + ++ids).padStart(12, "0")}`,
    publicReferenceFactory: () => `RF-ORDER-${String(instance * 1000 + ++references).padStart(20, "0")}`,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== "POST") return new Response("method", { status: 405 });
    const body = await request.json() as CreateBody | DetailBody;
    const counted = counting(env.BUSINESS);
    if (body.action === "create") {
      const receipt = await repository(counted.db).createOrder(body.submission, body.verifiedQuote, body.key, body.requestId);
      const stored = await env.BUSINESS.prepare("SELECT id, total_piastres, (SELECT count(*) FROM order_lines WHERE order_id = orders.id) AS line_count FROM orders WHERE public_reference = ?").bind(receipt.reference).all<{ id: string; total_piastres: number; line_count: number }>();
      const row = stored.results?.[0];
      if (row === undefined) return Response.json({ error: "missing" }, { status: 500 });
      return Response.json({ receipt, orderId: row.id, totalPiastres: row.total_piastres, lineCount: row.line_count, stats: counted.stats }, {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (body.action === "detail") {
      const detail = await repository(counted.db).getOrder(body.orderId);
      return Response.json({ detail, stats: counted.stats }, { headers: { "Cache-Control": "no-store" } });
    }
    return Response.json({ error: "action" }, { status: 400 });
  },
};
