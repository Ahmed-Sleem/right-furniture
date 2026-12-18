import { P6ProofCapabilityService } from "./p6-capability.js";
import { P6DomainError, P6ProofRepository, type P6ExternalMatch, type P6MutationContext, type P6PrivateProofRecord, type P6ProofReservation, type P6ProofSubmissionContext } from "./p6-repository.js";
import { validateSingleP6ProofImage, type P6ProofMetadata, type P6ProofMediaType } from "./p6-image.js";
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
      await this.finalizeFromPrivateStore(reservation, reservation.submission === "fresh");
    }
    return { paymentState: "awaiting_manual_check" };
  }

  /** Bounded reconciliation repairs an interrupted object/database handoff without object listing. */
  public async reconcileReservations(limit: number): Promise<{ readonly finalized: number; readonly abandoned: number; readonly deferred: number }> {
    const reservations = await this.repository.listReservedProofs(limit);
    let finalized = 0;
    let abandoned = 0;
    let deferred = 0;
    for (const reservation of reservations) {
      try {
        const outcome = await this.reconcileReservation(reservation);
        if (outcome === "finalized") finalized += 1;
        else abandoned += 1;
      } catch {
        // An unavailable private store is retried later; no unsafe database guess is made.
        deferred += 1;
      }
    }
    return { finalized, abandoned, deferred };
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

  public async confirmInstapay(attemptId: string, expectedRevision: number, context: P6MutationContext, match: P6ExternalMatch): Promise<{ readonly paymentState: "paid"; readonly revision: number }> {
    return await this.repository.confirmInstapay(attemptId, expectedRevision, context, match);
  }

  public async rejectInstapay(attemptId: string, expectedRevision: number, reason: string, context: P6MutationContext): Promise<{ readonly paymentState: "rejected"; readonly revision: number }> {
    return await this.repository.rejectInstapay(attemptId, expectedRevision, reason, context);
  }

  private async finalizeFromPrivateStore(reservation: P6ProofReservation, abandonMismatch = true): Promise<void> {
    const stored = await this.objects.get(reservation.objectKey);
    if (stored === undefined || stored.mediaType !== reservation.mediaType) {
      if (abandonMismatch) {
        await this.objects.delete(reservation.objectKey);
        await this.repository.abandonProof(reservation.proofId);
      }
      throw new P6DomainError("object_mismatch");
    }
    let image;
    try {
      image = await validateSingleP6ProofImage([stored.bytes]);
    } catch {
      if (abandonMismatch) {
        await this.objects.delete(reservation.objectKey);
        await this.repository.abandonProof(reservation.proofId);
      }
      throw new P6DomainError("object_mismatch");
    }
    if (!sameMetadata(reservation, image)) {
      if (abandonMismatch) {
        await this.objects.delete(reservation.objectKey);
        await this.repository.abandonProof(reservation.proofId);
      }
      throw new P6DomainError("object_mismatch");
    }
    // A database finalization conflict must not delete a potentially accepted object.
    await this.repository.finalizeProof(reservation.proofId, image);
  }

  private async reconcileReservation(reservation: P6ProofReservation): Promise<"finalized" | "abandoned"> {
    const stored = await this.objects.get(reservation.objectKey);
    if (stored === undefined || stored.mediaType !== reservation.mediaType) {
      await this.objects.delete(reservation.objectKey);
      await this.repository.abandonProof(reservation.proofId);
      return "abandoned";
    }
    let image;
    try {
      image = await validateSingleP6ProofImage([stored.bytes]);
    } catch {
      await this.objects.delete(reservation.objectKey);
      await this.repository.abandonProof(reservation.proofId);
      return "abandoned";
    }
    if (!sameMetadata(reservation, image)) {
      await this.objects.delete(reservation.objectKey);
      await this.repository.abandonProof(reservation.proofId);
      return "abandoned";
    }
    // Leave a database conflict for a later bounded reconciliation; do not purge an accepted object.
    await this.repository.finalizeProof(reservation.proofId, image);
    return "finalized";
  }
}

export type { P6PrivateProofRecord };
