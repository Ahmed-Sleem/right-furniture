const REQUEST_ID_PATTERN = /^rf_[A-Za-z0-9_-]{16,96}$/;

/** Accept a caller correlation ID only when it has the application-safe shape. */
export function requestIdFromHeader(value: string | undefined): string {
  if (value !== undefined && REQUEST_ID_PATTERN.test(value)) {
    return value;
  }

  return `rf_${crypto.randomUUID().replaceAll("-", "")}`;
}
