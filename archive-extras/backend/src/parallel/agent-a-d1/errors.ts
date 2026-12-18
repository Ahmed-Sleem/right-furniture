/** Stable, safe errors shared by the hidden native D1 command layer. */
export type D1DomainErrorCode =
  | "not_found"
  | "revision_conflict"
  | "invalid_transition"
  | "idempotency_conflict"
  | "quote_stale"
  | "payment_method_unavailable"
  | "invalid_catalog_line"
  | "service_unavailable"
  | "capability_invalid"
  | "capability_expired"
  | "capability_used"
  | "object_mismatch"
  | "invalid_proof"
  | "invalid_submission"
  | "export_too_large"
  | "correlation_rejected";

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
