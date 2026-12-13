import { validateP5WorkflowConfig, type P5WorkflowConfigInput } from "../../src/workflows/p5-config.js";
import { type P5QuoteTokenService, type P5VerifiedQuote } from "../../src/workflows/p5-quote-token.js";
import { P5OrderRepository } from "../../src/workflows/p5-repository.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./pglite.js";

export const P5_NOW = Date.parse("2027-04-15T09:00:00.000Z");
export const P5_CSRF_TOKEN = "r".repeat(32);

export const TEST_P5_WORKFLOW_INPUT: P5WorkflowConfigInput = {
  expectedPublicHost: "www.synthetic-shop.test",
  expectedTurnstileHostname: "www.synthetic-shop.test",
  orderTurnstileAction: "checkout_order",
  publicBodyLimitBytes: 8192,
  idempotencyTtlSeconds: 86_400,
  quoteTtlSeconds: 300,
  orderListMaxLimit: 50,
  aggregateMaxDays: 31,
  cardPaymentMode: "disabled",
  catalog: {
    version: "synthetic-catalog-v1",
    deliveryFeePiastres: 100_000,
    products: [
      {
        id: "right-sofa",
        label: "RIGHT SOFA",
        variants: [{ id: "standard", label: "Standard", unitPricePiastres: 3_490_000 }],
      },
      {
        id: "right-bed",
        label: "RIGHT BED",
        variants: [
          { id: "full", label: "Full", unitPricePiastres: 2_510_000 },
          { id: "queen", label: "Queen", unitPricePiastres: 2_675_000 },
          { id: "king", label: "King", unitPricePiastres: 2_840_000 },
        ],
      },
    ],
  },
};

export function createSequenceFactory(): () => string {
  let sequence = 1;
  return () => {
    const tail = String(sequence).padStart(12, "0");
    sequence += 1;
    return `10000000-0000-7000-8000-${tail}`;
  };
}

export function createOrderReferenceFactory(): () => string {
  let sequence = 1;
  return () => {
    const value = String(sequence).padStart(20, "0");
    sequence += 1;
    return `RF-ORDER-${value}`;
  };
}

export function createSyntheticQuoteTokens(): P5QuoteTokenService {
  const values = new Map<string, P5VerifiedQuote>();
  let sequence = 1;
  return {
    async issue(quote) {
      const token = `synthetic_quote_${String(sequence).padStart(40, "0")}`;
      sequence += 1;
      values.set(token, {
        catalogVersion: quote.catalogVersion,
        items: quote.items.map((item) => ({ ...item })),
        expiresAt: quote.expiresAt,
      });
      return token;
    },
    async verify(token) {
      const quote = values.get(token);
      return quote === undefined ? undefined : {
        catalogVersion: quote.catalogVersion,
        items: quote.items.map((item) => ({ ...item })),
        expiresAt: quote.expiresAt,
      };
    },
  };
}

export async function createP5SyntheticStore(configInput: P5WorkflowConfigInput = TEST_P5_WORKFLOW_INPUT): Promise<{
  readonly database: Awaited<ReturnType<typeof createMigratedSyntheticDatabase>>;
  readonly repository: P5OrderRepository;
}> {
  const database = await createMigratedSyntheticDatabase();
  const repository = new P5OrderRepository(
    pgliteExecutor(database),
    validateP5WorkflowConfig(configInput),
    {
      now: () => P5_NOW,
      idFactory: createSequenceFactory(),
      publicReferenceFactory: createOrderReferenceFactory(),
    },
  );
  return { database, repository };
}

export function p5PublicRequest(path: string, body: unknown, overrides: RequestInit = {}): Request {
  const headers = new Headers(overrides.headers);
  if (!headers.has("Host")) headers.set("Host", TEST_P5_WORKFLOW_INPUT.expectedPublicHost);
  if (!headers.has("Origin")) headers.set("Origin", `https://${TEST_P5_WORKFLOW_INPUT.expectedPublicHost}`);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return new Request(`https://${TEST_P5_WORKFLOW_INPUT.expectedPublicHost}${path}`, {
    method: "POST",
    ...overrides,
    headers,
    body: JSON.stringify(body),
  });
}

export function p5Key(seed: string): string {
  return `p5-${seed.padEnd(40, "x").slice(0, 40)}`;
}

export function p5QuoteBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    items: [{ product_id: "right-sofa", variant_id: "standard", quantity: 1 }],
    governorate_city: "Cairo",
    district: "Maadi",
    address: "12 Synthetic Street, Maadi",
    ...overrides,
  };
}

export function p5OrderBody(quoteToken: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...p5QuoteBody(),
    quote_token: quoteToken,
    catalog_version: TEST_P5_WORKFLOW_INPUT.catalog.version,
    name: "Synthetic Order Customer",
    primary_mobile: "010 1234 5678",
    email: "synthetic.customer@example.test",
    spare_mobiles: ["011 1234 5678"],
    delivery_notes: "Please contact before arrival.",
    payment_method: "cod",
    turnstile_token: "synthetic-turnstile-token-checkout-order",
    ...overrides,
  };
}
