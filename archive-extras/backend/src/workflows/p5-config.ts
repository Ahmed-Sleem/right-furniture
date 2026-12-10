import { normalizeExpectedDnsHost } from "../http-host.js";
import { validateP5CatalogConfig, type P5CatalogConfig, type P5CatalogConfigInput } from "./p5-catalog.js";

const ACTION_PATTERN = /^[a-z][a-z0-9_]{2,63}$/;

export interface P5WorkflowConfigInput {
  readonly expectedPublicHost: string;
  readonly expectedTurnstileHostname: string;
  readonly orderTurnstileAction: string;
  readonly publicBodyLimitBytes: number;
  readonly idempotencyTtlSeconds: number;
  readonly quoteTtlSeconds: number;
  readonly orderListMaxLimit: number;
  readonly aggregateMaxDays: number;
  /** Card creation is fail-closed until the later L7/P0b owned configuration replaces this local/test-only contract. */
  readonly cardPaymentMode: "disabled";
  readonly catalog: P5CatalogConfigInput;
}

export interface P5WorkflowConfig {
  readonly expectedPublicHost: string;
  readonly expectedPublicOrigin: string;
  readonly expectedTurnstileHostname: string;
  readonly orderTurnstileAction: string;
  readonly publicBodyLimitBytes: number;
  readonly idempotencyTtlSeconds: number;
  readonly quoteTtlSeconds: number;
  readonly orderListMaxLimit: number;
  readonly aggregateMaxDays: number;
  readonly cardPaymentMode: "disabled";
  readonly catalog: P5CatalogConfig;
}

function boundedInteger(value: number, label: string, minimum: number, maximum: number): number {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`P5 ${label} must be an integer from ${minimum} through ${maximum}.`);
  }
  return value;
}

/** Validates only non-secret, injected local/test P5 contracts; no deployment binding is created here. */
export function validateP5WorkflowConfig(input: P5WorkflowConfigInput): P5WorkflowConfig {
  const expectedPublicHost = normalizeExpectedDnsHost(input.expectedPublicHost, "expectedPublicHost");
  const expectedTurnstileHostname = normalizeExpectedDnsHost(input.expectedTurnstileHostname, "expectedTurnstileHostname");
  const orderTurnstileAction = input.orderTurnstileAction.trim();
  if (!ACTION_PATTERN.test(orderTurnstileAction)) {
    throw new Error("P5 orderTurnstileAction must be a bounded lower-case Turnstile action.");
  }
  if (input.cardPaymentMode !== "disabled") {
    throw new Error("P5 cardPaymentMode must remain disabled until the L7/P0b owned configuration is complete.");
  }
  return {
    expectedPublicHost,
    expectedPublicOrigin: `https://${expectedPublicHost}`,
    expectedTurnstileHostname,
    orderTurnstileAction,
    publicBodyLimitBytes: boundedInteger(input.publicBodyLimitBytes, "publicBodyLimitBytes", 512, 16_384),
    idempotencyTtlSeconds: boundedInteger(input.idempotencyTtlSeconds, "idempotencyTtlSeconds", 60, 604_800),
    quoteTtlSeconds: boundedInteger(input.quoteTtlSeconds, "quoteTtlSeconds", 60, 3_600),
    orderListMaxLimit: boundedInteger(input.orderListMaxLimit, "orderListMaxLimit", 1, 100),
    aggregateMaxDays: boundedInteger(input.aggregateMaxDays, "aggregateMaxDays", 1, 366),
    cardPaymentMode: "disabled",
    catalog: validateP5CatalogConfig(input.catalog),
  };
}
