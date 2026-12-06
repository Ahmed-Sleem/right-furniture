export type P7PaymobEnvironment = "test" | "live";

export interface P7WorkflowConfigInput {
  readonly environment: P7PaymobEnvironment;
  readonly credentialEnvironment: P7PaymobEnvironment;
  readonly integrationEnvironment: P7PaymobEnvironment;
  readonly cardIntegrationId: number;
  readonly callbackBodyLimitBytes: number;
}

export interface P7WorkflowConfig {
  readonly environment: P7PaymobEnvironment;
  readonly cardIntegrationId: number;
  readonly callbackBodyLimitBytes: number;
}

/**
 * This local fixture validator never reads credentials. It makes a future
 * deployment prove that its selected key and integration environment agree.
 */
export function validateP7WorkflowConfig(input: P7WorkflowConfigInput): P7WorkflowConfig {
  if (
    (input.environment !== "test" && input.environment !== "live")
    || input.credentialEnvironment !== input.environment
    || input.integrationEnvironment !== input.environment
  ) throw new Error("P7 Paymob credential and integration environments must match exactly.");
  if (!Number.isSafeInteger(input.cardIntegrationId) || input.cardIntegrationId < 1 || input.cardIntegrationId > 2_147_483_647) {
    throw new Error("P7 card integration ID must be a positive safe integer.");
  }
  if (!Number.isSafeInteger(input.callbackBodyLimitBytes) || input.callbackBodyLimitBytes < 256 || input.callbackBodyLimitBytes > 65_536) {
    throw new Error("P7 callback body limit must be from 256 through 65536 bytes.");
  }
  return { environment: input.environment, cardIntegrationId: input.cardIntegrationId, callbackBodyLimitBytes: input.callbackBodyLimitBytes };
}
