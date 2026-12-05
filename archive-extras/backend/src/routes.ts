export const P1_ROUTE_MANIFEST = [
  {
    method: "GET",
    path: "/api/v1/health",
    purpose: "Safe foundation health check; no business data and no side effects.",
  },
] as const;

export const P3_ADMIN_ROUTE_MANIFEST = [
  {
    method: "GET",
    path: "/api/v1/admin/bootstrap",
    purpose: "Protected identity/CSRF bootstrap only; no workflow or business data.",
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

/** P3 owns one unmounted protected read-only bootstrap route, never a workflow. */
export function assertP3AdminRouteManifestIsShellOnly(): void {
  if (
    P3_ADMIN_ROUTE_MANIFEST.length !== 1
    || P3_ADMIN_ROUTE_MANIFEST[0]?.method !== "GET"
    || P3_ADMIN_ROUTE_MANIFEST[0]?.path !== "/api/v1/admin/bootstrap"
  ) {
    throw new Error("P3 may expose only the protected admin bootstrap route.");
  }
}
