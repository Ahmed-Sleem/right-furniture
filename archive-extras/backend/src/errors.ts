export const SAFE_ERROR_CODES = [
  "not_found",
  "unauthorized",
  "bad_request",
  "payload_too_large",
  "too_many_requests",
  "conflict",
  "unprocessable_entity",
  "internal_error",
  "service_unavailable",
  "quote_stale",
  "payment_method_unavailable",
] as const;
export type SafeErrorCode = typeof SAFE_ERROR_CODES[number];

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
