/** Hidden no-file P6 port. Caller must supply an abort-owned withD1BusinessRequest repository.
 * Only error vocabulary is adapted: no SQL translation, new authority, files, routes or auth bypass. */
import type { P6AdminReviewWorkflow } from "../workflows/p6-admin.js";
import { P6DomainError } from "../workflows/p6-repository.js";
import { D1DomainError } from "../parallel/agent-a-d1/errors.js";
import type { D1InstaPayRepository } from "../parallel/agent-a-d1/instapay.js";

type ReviewRepository = Pick<D1InstaPayRepository, keyof P6AdminReviewWorkflow>;
export async function d1P6Operation<Value>(work:()=>Promise<Value>):Promise<Value> {
  try { return await work(); }
  catch(error) {
    if (error instanceof D1DomainError) switch(error.code) {
      case "not_found": case "revision_conflict": case "invalid_transition": case "invalid_submission":
      case "capability_invalid": case "capability_expired": case "capability_used": case "object_mismatch": case "invalid_proof": case "idempotency_conflict":
        throw new P6DomainError(error.code);
    }
    // Database/constraint/unknown failures never expose native SQL or error details.
    throw new P6DomainError("service_unavailable");
  }
}
export function createD1P6ReviewPort(repository:ReviewRepository):P6AdminReviewWorkflow {
  return Object.freeze({
    listReviewAttempts:input=>d1P6Operation(()=>repository.listReviewAttempts(input)),
    getReviewAttempt:id=>d1P6Operation(()=>repository.getReviewAttempt(id)),
    confirmInstapay:(id,revision,context,match)=>d1P6Operation(()=>repository.confirmInstapay(id,revision,context,match)),
    rejectInstapay:(id,revision,reason,context)=>d1P6Operation(()=>repository.rejectInstapay(id,revision,reason,context)),
  });
}
