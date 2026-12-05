import { normalizeExpectedDnsHost } from "../http-host.js";

const ACTION_PATTERN = /^[a-z][a-z0-9_]{2,63}$/;
const SAFE_SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export interface P4WorkflowConfigInput {
  readonly expectedPublicHost: string;
  readonly expectedTurnstileHostname: string;
  readonly consultationTurnstileAction: string;
  readonly newsletterTurnstileAction: string;
  readonly allowedProductIds: readonly string[];
  readonly allowedSubscriberSources: readonly string[];
  readonly allowedSubscriberCopyVersions: readonly string[];
  readonly publicBodyLimitBytes: number;
  readonly idempotencyTtlSeconds: number;
  readonly subscriberExportMaxRows: number;
  readonly subscriberExportMaxDays: number;
}

export interface P4WorkflowConfig {
  readonly expectedPublicHost: string;
  readonly expectedPublicOrigin: string;
  readonly expectedTurnstileHostname: string;
  readonly consultationTurnstileAction: string;
  readonly newsletterTurnstileAction: string;
  readonly allowedProductIds: ReadonlySet<string>;
  readonly allowedSubscriberSources: ReadonlySet<string>;
  readonly allowedSubscriberCopyVersions: ReadonlySet<string>;
  readonly publicBodyLimitBytes: number;
  readonly idempotencyTtlSeconds: number;
  readonly subscriberExportMaxRows: number;
  readonly subscriberExportMaxDays: number;
}

function validatedAction(value: string, label: string): string {
  const action = value.trim();
  if (!ACTION_PATTERN.test(action)) {
    throw new Error(`P4 ${label} must be a bounded lower-case Turnstile action.`);
  }
  return action;
}

function validatedDistinctSlugs(values: readonly string[], label: string, minimum = 1): ReadonlySet<string> {
  const normalized = values.map((value) => value.trim());
  if (
    normalized.length < minimum
    || normalized.some((value) => !SAFE_SLUG_PATTERN.test(value))
    || new Set(normalized).size !== normalized.length
  ) {
    throw new Error(`P4 ${label} must be ${minimum === 0 ? "distinct safe values" : "a non-empty set of distinct safe values"}.`);
  }
  return new Set(normalized);
}

function boundedInteger(value: number, label: string, minimum: number, maximum: number): number {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`P4 ${label} must be an integer from ${minimum} through ${maximum}.`);
  }
  return value;
}

/**
 * Validates the explicit P4 route contract used only by injected local/test
 * seams. It deliberately contains no provider credential or deployment binding.
 */
export function validateP4WorkflowConfig(input: P4WorkflowConfigInput): P4WorkflowConfig {
  const expectedPublicHost = normalizeExpectedDnsHost(input.expectedPublicHost, "expectedPublicHost");
  const expectedTurnstileHostname = normalizeExpectedDnsHost(
    input.expectedTurnstileHostname,
    "expectedTurnstileHostname",
  );
  const consultationTurnstileAction = validatedAction(input.consultationTurnstileAction, "consultationTurnstileAction");
  const newsletterTurnstileAction = validatedAction(input.newsletterTurnstileAction, "newsletterTurnstileAction");
  if (consultationTurnstileAction === newsletterTurnstileAction) {
    throw new Error("P4 consultation and newsletter must use distinct Turnstile actions.");
  }

  return {
    expectedPublicHost,
    expectedPublicOrigin: `https://${expectedPublicHost}`,
    expectedTurnstileHostname,
    consultationTurnstileAction,
    newsletterTurnstileAction,
    allowedProductIds: validatedDistinctSlugs(input.allowedProductIds, "allowedProductIds", 0),
    allowedSubscriberSources: validatedDistinctSlugs(input.allowedSubscriberSources, "allowedSubscriberSources"),
    allowedSubscriberCopyVersions: validatedDistinctSlugs(input.allowedSubscriberCopyVersions, "allowedSubscriberCopyVersions"),
    publicBodyLimitBytes: boundedInteger(input.publicBodyLimitBytes, "publicBodyLimitBytes", 512, 16_384),
    idempotencyTtlSeconds: boundedInteger(input.idempotencyTtlSeconds, "idempotencyTtlSeconds", 60, 604_800),
    subscriberExportMaxRows: boundedInteger(input.subscriberExportMaxRows, "subscriberExportMaxRows", 1, 10_000),
    subscriberExportMaxDays: boundedInteger(input.subscriberExportMaxDays, "subscriberExportMaxDays", 1, 366),
  };
}
