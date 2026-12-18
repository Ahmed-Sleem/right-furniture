import type { P6ExternalMatch } from "./p6-validation.js";
import { P6ProofCapabilityService } from "./p6-capability.js";
import { P6DomainError, P6ProofRepository, type P6MutationContext, type P6PrivateProofRecord, type P6ProofReservation, type P6ProofSubmissionContext } from "./p6-repository.js";
import { P6ProofValidationError, validateSingleP6ProofImage, type P6ProofMetadata, type P6ProofMediaType } from "./p6-image.js";
import type { P6ReviewInput, P6ReviewSummary } from "./p6-review.js";
import type { P6PrivateObjectStore } from "./p6-store.js";

function sameMetadata(left: P6ProofMetadata, right: P6ProofMetadata): boolean {
  return left.mediaType === right.mediaType
    && left.byteSize === right.byteSize
    && left.width === right.width
    && left.height === right.height
    && left.checksumSha256 === right.checksumSha256;
}

/**
 * Library P6 proof authority. The separately gated synthetic multipart handler
 * reuses this workflow; this module defines no HTTP route or provider adapter.
 */
export class P6ProofWorkflow {
  public constructor(
    private readonly repository: P6ProofRepository,
    private readonly capabilities: P6ProofCapabilityService,
    private readonly objects: P6PrivateObjectStore,
  ) {}

  public async issueUploadCapability(attemptId: string, orderReference: string): Promise<{ readonly capability: string; readonly expiresAt: string }> {
    const claims = await this.repository.prepareCapability(attemptId, orderReference, this.capabilities.expiresAt());
    return await this.capabilities.issue(claims);
  }

  /** One valid binary image transitions only to awaiting manual review, never paid. */
  public async submitProof(
    capability: string,
    files: readonly Uint8Array[],
    submission?: P6ProofSubmissionContext,
  ): Promise<{ readonly paymentState: "awaiting_manual_check" }> {
    const verification = await this.capabilities.verify(capability, submission === undefined ? {} : { orderReference: submission.orderReference });
    if (verification.kind === "invalid") throw new P6DomainError("capability_invalid");
    if (verification.kind === "expired") throw new P6DomainError("capability_expired");
    const image = await validateSingleP6ProofImage(files);
    const reservation = await this.repository.reserveProof(verification.claims, image, submission);
    if (reservation.submission === "fresh") {
      await this.objects.put({ objectKey: reservation.objectKey, bytes: image.bytes, mediaType: image.mediaType });
    }
    if (reservation.submission !== "accepted") {
      // A retry must not overwrite, purge, or abandon an in-flight original upload.
      await this.finalizeFromPrivateStore(reservation);
    }
    return { paymentState: "awaiting_manual_check" };
  }

  /** Count-bounded library repair, not a scheduled runner: invocation deadline/fair admission remain separate gates. */
  public async reconcileReservations(limit: number): Promise<{ readonly finalized: number; readonly abandoned: number; readonly deferred: number }> {
    const reservations = await this.repository.listReservedProofs(limit);
    let finalized = 0;
    let abandoned = 0;
    let deferred = 0;
    for (const reservation of reservations) {
      try {
        const outcome = await this.reconcileReservation(reservation);
        if (outcome === "finalized") finalized += 1;
        else if (outcome === "abandoned") abandoned += 1;
        else deferred += 1;
      } catch {
        // An unavailable private store is retried later; no unsafe database guess is made.
        deferred += 1;
      }
    }
    return { finalized, abandoned, deferred };
  }

  /** Scheduled admission reuses the same object/SQL repair authority as library reconciliation. */
  public async reconcileNextReservation(): Promise<"finalized" | "abandoned" | "deferred" | undefined> {
    const reservation = await this.repository.claimReservedProof();
    if (reservation === undefined) return undefined;
    try { return await this.reconcileReservation(reservation); }
    catch { return "deferred"; }
  }

  public async listReviewAttempts(input: P6ReviewInput): Promise<{ readonly items: readonly P6ReviewSummary[]; readonly nextCursor?: string }> {
    return await this.repository.listReviewAttempts(input);
  }

  public async getReviewAttempt(attemptId: string): Promise<P6ReviewSummary> {
    return await this.repository.getReviewAttempt(attemptId);
  }

  public async readPrivateProof(attemptId: string): Promise<{ readonly bytes: Uint8Array; readonly mediaType: P6ProofMediaType }> {
    const expected = await this.repository.getPrivateProof(attemptId);
    const stored = await this.objects.get(expected.objectKey);
    if (stored === undefined || stored.mediaType !== expected.mediaType) throw new P6DomainError("not_found");
    const image = await validateSingleP6ProofImage([stored.bytes]);
    if (!sameMetadata(expected, image)) throw new P6DomainError("not_found");
    return { bytes: image.bytes, mediaType: image.mediaType };
  }

  public async confirmInstapay(attemptId: string, expectedRevision: number, context: P6MutationContext, match:P6ExternalMatch): Promise<{ readonly paymentState: "paid"; readonly revision: number }> {
    return await this.repository.confirmInstapay(attemptId, expectedRevision, context,match);
  }

  public async rejectInstapay(attemptId: string, expectedRevision: number, reason: string, context: P6MutationContext): Promise<{ readonly paymentState: "rejected"; readonly revision: number }> {
    return await this.repository.rejectInstapay(attemptId, expectedRevision, reason, context);
  }

  /** One metadata-validation owner for original uploads, retries, and internal repair. */
  private async observePrivateProof(reservation: P6ProofReservation): Promise<P6ProofMetadata | undefined> {
    const stored = await this.objects.get(reservation.objectKey);
    if (stored === undefined) return undefined;
    if (stored.mediaType !== reservation.mediaType) throw new P6DomainError("object_mismatch");
    let image;
    try { image = await validateSingleP6ProofImage([stored.bytes]); }
    catch (error) {
      if (error instanceof P6ProofValidationError) throw new P6DomainError("object_mismatch");
      throw error;
    }
    if (!sameMetadata(reservation, image)) throw new P6DomainError("object_mismatch");
    return image;
  }

  private async finalizeFromPrivateStore(reservation: P6ProofReservation): Promise<void> {
    const image = await this.observePrivateProof(reservation);
    if (image === undefined) throw new P6DomainError("object_mismatch");
    // Never delete on mismatch or a SQL conflict, including a fresh original upload.
    await this.repository.finalizeProof(reservation.proofId, image);
  }

  private async reconcileReservation(reservation: P6ProofReservation): Promise<"finalized" | "abandoned" | "deferred"> {
    let image;
    try { image = await this.observePrivateProof(reservation); }
    catch (error) {
      if (!(error instanceof P6DomainError) || error.code !== "object_mismatch") throw error;
      // Committed objects are create-once: retain corrupt bytes privately, never purge a stale snapshot.
      await this.repository.abandonProof(reservation.proofId);
      return "abandoned";
    }
    if (image === undefined) {
      // A negative read alone is NOT final: an earlier put may still commit.
      if (!await this.objects.fenceMissing(reservation.objectKey)) return "deferred";
      await this.repository.abandonProof(reservation.proofId);
      return "abandoned";
    }
    await this.repository.finalizeProof(reservation.proofId, image);
    return "finalized";
  }
}

export type { P6PrivateProofRecord };
