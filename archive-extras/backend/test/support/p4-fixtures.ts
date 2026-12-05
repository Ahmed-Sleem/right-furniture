import { validateP4WorkflowConfig, type P4WorkflowConfigInput } from "../../src/workflows/p4-config.js";
import { P4WorkflowRepository, type P4TurnstileVerifier } from "../../src/workflows/p4-repository.js";
import { createMigratedSyntheticDatabase, pgliteExecutor } from "./pglite.js";

export const P4_NOW = Date.parse("2027-03-10T09:00:00.000Z");
export const P4_CSRF_TOKEN = "p".repeat(32);

export const TEST_P4_WORKFLOW_INPUT: P4WorkflowConfigInput = {
  expectedPublicHost: "www.synthetic-shop.test",
  expectedTurnstileHostname: "www.synthetic-shop.test",
  consultationTurnstileAction: "consultation_request",
  newsletterTurnstileAction: "newsletter_subscribe",
  allowedProductIds: ["right-sofa", "ety"],
  allowedSubscriberSources: ["site_newsletter"],
  allowedSubscriberCopyVersions: ["newsletter_v1"],
  publicBodyLimitBytes: 4096,
  idempotencyTtlSeconds: 86_400,
  subscriberExportMaxRows: 100,
  subscriberExportMaxDays: 31,
};

export const acceptingTurnstileVerifier: P4TurnstileVerifier = {
  async verify(input) {
    return {
      success: input.token.startsWith("synthetic-turnstile-token-"),
      action: input.expectedAction,
      hostname: input.expectedHostname,
    };
  },
};

export function createSequenceFactory(): () => string {
  let sequence = 1;
  return () => {
    const tail = String(sequence).padStart(12, "0");
    sequence += 1;
    return `00000000-0000-7000-8000-${tail}`;
  };
}

export function createReferenceFactory(): () => string {
  let sequence = 1;
  return () => {
    const value = String(sequence).padStart(20, "0");
    sequence += 1;
    return `RF-CALL-${value}`;
  };
}

export async function createP4SyntheticStore(configInput: P4WorkflowConfigInput = TEST_P4_WORKFLOW_INPUT): Promise<{
  readonly database: Awaited<ReturnType<typeof createMigratedSyntheticDatabase>>;
  readonly repository: P4WorkflowRepository;
}> {
  const database = await createMigratedSyntheticDatabase();
  const repository = new P4WorkflowRepository(
    pgliteExecutor(database),
    validateP4WorkflowConfig(configInput),
    {
      now: () => P4_NOW,
      idFactory: createSequenceFactory(),
      publicReferenceFactory: createReferenceFactory(),
    },
  );
  return { database, repository };
}

export function publicRequest(
  path: string,
  body: unknown,
  idempotencyKey = "p4-idempotency-key-0000000000000001",
  overrides: RequestInit = {},
): Request {
  const headers = new Headers(overrides.headers);
  if (!headers.has("Host")) headers.set("Host", TEST_P4_WORKFLOW_INPUT.expectedPublicHost);
  if (!headers.has("Origin")) headers.set("Origin", `https://${TEST_P4_WORKFLOW_INPUT.expectedPublicHost}`);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (!headers.has("Idempotency-Key")) headers.set("Idempotency-Key", idempotencyKey);
  return new Request(`https://${TEST_P4_WORKFLOW_INPUT.expectedPublicHost}${path}`, {
    method: "POST",
    ...overrides,
    headers,
    body: JSON.stringify(body),
  });
}

export function consultationBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "Synthetic Customer",
    primary_mobile: "+20 10 1234 5678",
    source: "custom_spaces",
    product_id: "right-sofa",
    turnstile_token: "synthetic-turnstile-token-consultation",
    ...overrides,
  };
}

export function subscriberBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    primary_mobile: "+20 11 1234 5678",
    source: "site_newsletter",
    displayed_copy_version: "newsletter_v1",
    turnstile_token: "synthetic-turnstile-token-newsletter",
    ...overrides,
  };
}
