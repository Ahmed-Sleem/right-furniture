export const P1_ROUTE_MANIFEST = [
  {
    method: "GET",
    path: "/api/v1/health",
    purpose: "Safe foundation health check; no business data and no side effects.",
  },
] as const;

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** A defense-in-depth assertion for P1's no-public-write boundary. */
export function assertP1RouteManifestIsReadOnly(): void {
  for (const route of P1_ROUTE_MANIFEST) {
    if (WRITE_METHODS.has(route.method)) {
      throw new Error(`P1 must not expose a write route: ${route.method} ${route.path}`);
    }
  }
}
