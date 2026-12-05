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

export const P4_PUBLIC_ROUTE_MANIFEST = [
  {
    method: "POST",
    path: "/api/v1/public/consultations",
    purpose: "Unmounted synthetic Custom request seam; never public until P0b/P8.",
  },
  {
    method: "POST",
    path: "/api/v1/public/newsletter-subscribers",
    purpose: "Unmounted synthetic mobile-list seam; never public until P0b/P8.",
  },
] as const;

export const P4_ADMIN_ROUTE_MANIFEST = [
  { method: "GET", path: "/api/v1/admin/consultations", purpose: "Bounded protected consultation queue." },
  { method: "GET", path: "/api/v1/admin/consultations/:id", purpose: "Protected consultation detail." },
  { method: "POST", path: "/api/v1/admin/consultations/:id/contact", purpose: "Protected contact activity." },
  { method: "POST", path: "/api/v1/admin/consultations/:id/follow-up", purpose: "Protected follow-up activity." },
  { method: "POST", path: "/api/v1/admin/consultations/:id/notes", purpose: "Protected staff note." },
  { method: "POST", path: "/api/v1/admin/consultations/:id/appointments", purpose: "Only path that may book a call." },
  { method: "POST", path: "/api/v1/admin/consultations/:id/appointments/:appointmentId/cancel", purpose: "Protected appointment cancellation." },
  { method: "POST", path: "/api/v1/admin/consultations/:id/complete", purpose: "Protected completed-call transition." },
  { method: "POST", path: "/api/v1/admin/consultations/:id/close", purpose: "Protected close outcome." },
  { method: "GET", path: "/api/v1/admin/subscribers", purpose: "Bounded protected mobile-list search." },
  { method: "GET", path: "/api/v1/admin/subscribers/export.csv", purpose: "Bounded deliberate CSV export." },
  { method: "GET", path: "/api/v1/admin/analytics", purpose: "Bounded server-side P4 workflow aggregates only." },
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

/** P4 owns only the two code-only public seams and an explicit finite admin workflow manifest. */
export function assertP4RouteManifestIsScoped(): void {
  const expectedPublicPaths = new Set([
    "POST /api/v1/public/consultations",
    "POST /api/v1/public/newsletter-subscribers",
  ]);
  const actualPublicPaths = new Set(P4_PUBLIC_ROUTE_MANIFEST.map((route) => `${route.method} ${route.path}`));
  if (
    actualPublicPaths.size !== expectedPublicPaths.size
    || [...expectedPublicPaths].some((path) => !actualPublicPaths.has(path))
    || P4_ADMIN_ROUTE_MANIFEST.some((route) => route.path.includes("products") || route.path.includes("inventory") || route.path.includes("campaign"))
  ) {
    throw new Error("P4 route manifest exceeds Custom calls and mobile-list scope.");
  }
}
