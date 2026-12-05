export type SafeErrorCode = "not_found" | "unauthorized" | "internal_error" | "service_unavailable";

export interface SafeErrorEnvelope {
  readonly error: {
    readonly code: SafeErrorCode;
    readonly message: string;
    readonly request_id: string;
  };
}

export function safeErrorEnvelope(
  code: SafeErrorCode,
  message: string,
  requestId: string,
): SafeErrorEnvelope {
  return {
    error: {
      code,
      message,
      request_id: requestId,
    },
  };
}
