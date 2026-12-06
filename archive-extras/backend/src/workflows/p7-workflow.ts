import type { P7PaymobClient } from "./p7-paymob.js";
import { P7AmbiguousCreateError } from "./p7-paymob.js";
import { P7PaymobRepository, type P7GatewayAttempt } from "./p7-repository.js";
import type { P7WorkflowConfig } from "./p7-config.js";

export interface P7HostedContinuation {
  readonly kind: "hosted_checkout";
  readonly continuationUrl: string;
  readonly merchantReference: string;
}

export interface P7RecoveryRequired {
  readonly kind: "recovery_required";
  readonly merchantReference: string;
}

/**
 * Orchestrates an injected client only. This class creates no network request,
 * has no secret/config loader, and is intentionally unmounted from Worker/API.
 */
export class P7PaymobHostedCheckoutWorkflow {
  public constructor(
    private readonly repository: P7PaymobRepository,
    private readonly client: P7PaymobClient,
    private readonly config: P7WorkflowConfig,
  ) {}

  public async start(orderId: string, requestId: string): Promise<P7HostedContinuation | P7RecoveryRequired> {
    const attempt = await this.repository.createGatewayAttempt(orderId, requestId);
    try {
      const created = await this.client.createIntention({
        merchantReference: attempt.merchantReference,
        amountPiastres: attempt.amountPiastres,
        currency: "EGP",
        cardIntegrationId: this.config.cardIntegrationId,
      });
      if (!this.isBoundResponse(created, attempt)) {
        await this.repository.markGatewayUnknown(attempt.attemptId, requestId);
        return { kind: "recovery_required", merchantReference: attempt.merchantReference };
      }
      await this.repository.bindCreatedIntention(attempt.attemptId, created.providerOrderId, created.providerIntentionId, requestId);
      return { kind: "hosted_checkout", continuationUrl: created.continuationUrl, merchantReference: attempt.merchantReference };
    } catch (error) {
      if (error instanceof P7AmbiguousCreateError) {
        await this.repository.markGatewayUnknown(attempt.attemptId, requestId);
        return { kind: "recovery_required", merchantReference: attempt.merchantReference };
      }
      throw error;
    }
  }

  /** Exists for synthetic reconciliation tests; live use remains P0b-gated. */
  public async reconcile(attempt: P7GatewayAttempt, requestId: string): Promise<P7GatewayAttempt> {
    const inquiry = await this.client.inquire({
      merchantReference: attempt.merchantReference,
      ...(attempt.providerOrderId === undefined ? {} : { providerOrderId: attempt.providerOrderId }),
    });
    return await this.repository.reconcileGatewayUnknown(attempt.attemptId, inquiry, requestId);
  }

  private isBoundResponse(
    created: Awaited<ReturnType<P7PaymobClient["createIntention"]>>,
    attempt: P7GatewayAttempt,
  ): boolean {
    return /^[A-Za-z0-9_-]{3,256}$/u.test(created.providerOrderId)
      && /^[A-Za-z0-9_-]{3,256}$/u.test(created.providerIntentionId)
      && /^https:\/\/[A-Za-z0-9.-]{1,253}(?::\d{2,5})?(?:\/|$)/u.test(created.continuationUrl)
      && attempt.amountPiastres > 0;
  }
}
