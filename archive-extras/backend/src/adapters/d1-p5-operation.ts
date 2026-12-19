/** One native-to-P5 error vocabulary for public and staff HTTP. No SQL or independent business rules. */
import { D1DomainError } from "../parallel/agent-a-d1/errors.js";
import { P5DomainError } from "../workflows/p5-repository.js";
import { P4ValidationError } from "../workflows/p4-validation.js";

export async function d1P5Operation<Value>(work: () => Promise<Value>): Promise<Value> {
  try { return await work(); }
  catch (error) {
    if (error instanceof D1DomainError) switch (error.code) {
      case "invalid_submission": throw new P4ValidationError("The native input is invalid.");
      case "not_found": case "revision_conflict": case "invalid_transition": case "idempotency_conflict":
      case "quote_stale": case "payment_method_unavailable": case "invalid_catalog_line":
        throw new P5DomainError(error.code);
    }
    throw new P5DomainError("service_unavailable");
  }
}
