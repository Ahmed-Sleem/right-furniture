/** Shared exact HTTPS host checks for intentionally unmounted route seams. */
const EXPECTED_HOST_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function normalizeExpectedDnsHost(value: string, label: string): string {
  const host = value.trim().toLowerCase();
  if (!EXPECTED_HOST_PATTERN.test(host)) {
    throw new Error(`${label} must be one lower-case DNS hostname without a port.`);
  }
  return host;
}

/** Rejects a direct/development origin, a mismatched URL host, and a mismatched Host header. */
export function isExactHttpsHostRequest(request: Request, expectedHost: string): boolean {
  const url = new URL(request.url);
  return (
    url.protocol === "https:"
    && url.port === "" && url.username === "" && url.password === ""
    && url.hostname.toLowerCase() === expectedHost
    && request.headers.get("Host")?.trim().toLowerCase() === expectedHost
  );
}
