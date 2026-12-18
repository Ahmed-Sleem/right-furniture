/** Stable, safe errors shared by the hidden native D1 command layer. */
export const D1_DOMAIN_ERROR_CODES = Object.freeze([
  "not_found",
  "revision_conflict",
  "invalid_transition",
  "idempotency_conflict",
  "quote_stale",
  "payment_method_unavailable",
  "invalid_catalog_line",
  "service_unavailable",
  "capability_invalid",
  "capability_expired",
  "capability_used",
  "object_mismatch",
  "invalid_proof",
  "invalid_submission",
  "export_too_large",
  "correlation_rejected",
] as const);
export type D1DomainErrorCode = typeof D1_DOMAIN_ERROR_CODES[number];
export function isD1DomainErrorCode(value: unknown): value is D1DomainErrorCode {
  return typeof value === "string" && (D1_DOMAIN_ERROR_CODES as readonly string[]).includes(value);
}

/** Only identifiers that current commands explicitly handle as bounded collision/race outcomes. */
export const D1_RETRY_CONSTRAINTS: readonly string[] = Object.freeze([
  "orders.public_reference", "payment_attempts.manual_reference", "payment_attempts.order_id",
]);

export class D1DomainError extends Error {
  public constructor(public readonly code: D1DomainErrorCode) {
    super(`Native D1 domain rule rejected the operation: ${code}.`);
    this.name = "D1DomainError";
  }
}

export class D1ServiceUnavailableError extends Error {
  public constructor() {
    super("The native D1 business service is unavailable.");
    this.name = "D1ServiceUnavailableError";
  }
}

/** A safe, allow-listed unique-constraint identity for bounded collision retry. */
export class D1ConstraintError extends Error {
  public constructor(public readonly constraint: string) {
    super("A native D1 uniqueness constraint rejected the operation.");
    this.name = "D1ConstraintError";
  }
}

export function isD1DomainError(error: unknown): error is D1DomainError {
  return error instanceof D1DomainError;
}
