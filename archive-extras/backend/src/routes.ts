import { ADMIN_SITE_ROOT, ADMIN_SITE_ASSET_PREFIX } from "./admin-site/contract.js";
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

export const P5_PUBLIC_ROUTE_MANIFEST = [
  {
    method: "POST",
    path: "/api/v1/public/checkout/quote",
    purpose: "Unmounted synthetic server-authoritative checkout quote seam.",
  },
  {
    method: "POST",
    path: "/api/v1/public/orders",
    purpose: "Unmounted synthetic COD order seam; never public until P0b/P8.",
  },
] as const;

export const P5_ADMIN_ROUTE_MANIFEST = [
  { method: "GET", path: "/api/v1/admin/orders", purpose: "Bounded protected order list/search." },
  { method: "GET", path: "/api/v1/admin/orders/:id", purpose: "Protected order detail." },
  { method: "POST", path: "/api/v1/admin/orders/:id/contact", purpose: "Protected order contact action." },
  { method: "POST", path: "/api/v1/admin/orders/:id/confirm", purpose: "Protected post-contact order confirmation." },
  { method: "POST", path: "/api/v1/admin/orders/:id/complete", purpose: "Protected business completion action." },
  { method: "POST", path: "/api/v1/admin/orders/:id/cancel", purpose: "Protected cancellation before completion." },
  { method: "POST", path: "/api/v1/admin/orders/:id/cod/confirm-collected", purpose: "Only P5 path that may record COD paid." },
  { method: "GET", path: "/api/v1/admin/customers", purpose: "Bounded protected phone-keyed customer list." },
  { method: "GET", path: "/api/v1/admin/customers/:id", purpose: "Protected current contact plus bounded history detail." },
  { method: "GET", path: "/api/v1/admin/analytics/orders", purpose: "Bounded server-side P5 order aggregates only." },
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
  { method: "GET", path: "/api/v1/admin/analytics/workflows", purpose: "Bounded server-side P4 consultation/subscriber aggregates only." },
] as const;

interface RouteManifestEntry {
  readonly method: string;
  readonly path: string;
}

function assertRoutesAreUnique(routes: readonly RouteManifestEntry[]): void {
  const seen = new Set<string>();
  for (const route of routes) {
    const key = `${route.method} ${route.path}`;
    if (seen.has(key)) throw new Error(`Route manifests must not duplicate ${key}.`);
    seen.add(key);
  }
}

/**
 * P4 and P5 are separately testable handlers today but will share the same
 * protected application later. Their aggregate routes must therefore remain
 * distinct now, before composition can make dispatch order a hidden authority.
 */
export function assertProtectedAnalyticsRouteContract(): void {
  const p4Analytics = P4_ADMIN_ROUTE_MANIFEST.filter((route) => route.path.includes("/analytics"));
  const p5Analytics = P5_ADMIN_ROUTE_MANIFEST.filter((route) => route.path.includes("/analytics"));
  if (
    p4Analytics.length !== 1
    || p4Analytics[0]?.method !== "GET"
    || p4Analytics[0]?.path !== "/api/v1/admin/analytics/workflows"
    || p5Analytics.length !== 1
    || p5Analytics[0]?.method !== "GET"
    || p5Analytics[0]?.path !== "/api/v1/admin/analytics/orders"
  ) {
    throw new Error("P4/P5 protected analytics must use their separate named route contract.");
  }
  assertRoutesAreUnique([...P4_ADMIN_ROUTE_MANIFEST, ...P5_ADMIN_ROUTE_MANIFEST]);
}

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

/** P5 is limited to local/synthetic quote, COD order, customer, and order aggregate seams. */
export function assertP5RouteManifestIsScoped(): void {
  assertProtectedAnalyticsRouteContract();
  const expectedPublicPaths = new Set([
    "POST /api/v1/public/checkout/quote",
    "POST /api/v1/public/orders",
  ]);
  const actualPublicPaths = new Set(P5_PUBLIC_ROUTE_MANIFEST.map((route) => `${route.method} ${route.path}`));
  const forbidden = /(?:instapay-proof|paymob|card|products|inventory|campaign|send|lookup)/iu;
  if (
    actualPublicPaths.size !== expectedPublicPaths.size
    || [...expectedPublicPaths].some((path) => !actualPublicPaths.has(path))
    || P5_ADMIN_ROUTE_MANIFEST.some((route) => forbidden.test(route.path))
  ) {
    throw new Error("P5 route manifest exceeds quote, COD order, customer, and aggregate scope.");
  }
}

/** P4 owns only the two code-only public seams and an explicit finite admin workflow manifest. */
export function assertP4RouteManifestIsScoped(): void {
  assertProtectedAnalyticsRouteContract();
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

/** Local/test proof seam; the default Worker injects no receipt/proof capability. */
export const P6_PUBLIC_ROUTE_MANIFEST = [
  { method: "POST", path: "/api/v1/public/orders/:publicReference/instapay-proof", purpose: "Bounded synthetic capability-bound proof submission, never payment confirmation." },
] as const;

export const P6_ADMIN_ROUTE_MANIFEST = [
  { method: "GET", path: "/api/v1/admin/instapay/attempts", purpose: "Protected bounded exact-code/state reconciliation queue." },
  { method: "GET", path: "/api/v1/admin/instapay/attempts/:attemptId", purpose: "Protected safe expected amount/code and proof-presence detail." },
  { method: "GET", path: "/api/v1/admin/instapay/attempts/:attemptId/proof", purpose: "Protected no-store private proof read." },
  { method: "POST", path: "/api/v1/admin/instapay/attempts/:attemptId/confirm", purpose: "Protected external-reconciliation payment confirmation." },
  { method: "POST", path: "/api/v1/admin/instapay/attempts/:attemptId/reject", purpose: "Protected reconciliation rejection with reason." },
] as const;

/** Exact upload plus finite protected review/read seams; never public reads or lookup. */
export function assertP6RouteManifestIsScoped(): void {
  const expectedAdmin = new Set([
    "GET /api/v1/admin/instapay/attempts",
    "GET /api/v1/admin/instapay/attempts/:attemptId",
    "GET /api/v1/admin/instapay/attempts/:attemptId/proof",
    "POST /api/v1/admin/instapay/attempts/:attemptId/confirm",
    "POST /api/v1/admin/instapay/attempts/:attemptId/reject",
  ]);
  const actualAdmin = new Set(P6_ADMIN_ROUTE_MANIFEST.map((route) => `${route.method} ${route.path}`));
  if (
    P6_PUBLIC_ROUTE_MANIFEST.length !== 1
    || P6_PUBLIC_ROUTE_MANIFEST[0].method !== "POST"
    || P6_PUBLIC_ROUTE_MANIFEST[0].path !== "/api/v1/public/orders/:publicReference/instapay-proof"
    || actualAdmin.size !== expectedAdmin.size
    || [...expectedAdmin].some((route) => !actualAdmin.has(route))
    || P6_ADMIN_ROUTE_MANIFEST.some((route) => /(?:url|list|presign|bucket|card|paymob|campaign)/iu.test(route.path))
  ) {
    throw new Error("P6 route manifest exceeds protected proof review scope.");
  }
}

/**
 * P7 exposes only library/adapter seams for synthetic provider fixtures. Even
 * the eventual provider endpoint is deliberately absent from the foundation
 * manifest until P0b proves the current Paymob contract and deployment setup.
 */
export const P7_PUBLIC_ROUTE_MANIFEST = [] as const;
export const P7_PROVIDER_ROUTE_MANIFEST = [] as const;

export function assertP7RouteManifestIsUnactivated(): void {
  if (P7_PUBLIC_ROUTE_MANIFEST.length !== 0 || P7_PROVIDER_ROUTE_MANIFEST.length !== 0) {
    throw new Error("P7 Paymob routes must remain unmounted until the P0b activation decision.");
  }
}

/** P8 workspace/public-client contracts have no mounted route, listener, or runtime asset. */
export const P8_WORKSPACE_ROUTE_MANIFEST = [] as const;
export const P8_PUBLIC_ROUTE_MANIFEST = [] as const;
export function assertP8RouteManifestIsUnactivated(): void {
  if (P8_WORKSPACE_ROUTE_MANIFEST.length !== 0 || P8_PUBLIC_ROUTE_MANIFEST.length !== 0) {
    throw new Error("P8 workspace and public-flow routes must remain unmounted until P9/P0b activation.");
  }
}

/** L5 opt-in protected document/assets, distinct from the unchanged P8 library contracts. */
export const L5_WORKSPACE_ROUTE_MANIFEST = [
  { method: "GET", path: ADMIN_SITE_ROOT }, { method: "HEAD", path: ADMIN_SITE_ROOT },
  { method: "GET", path: `${ADMIN_SITE_ASSET_PREFIX}:name` }, { method: "HEAD", path: `${ADMIN_SITE_ASSET_PREFIX}:name` },
] as const;

/**
 * L1's static route-owner table. It deliberately names only route families
 * that have a local Fetch handler. P7 provider and P8 browser/workspace
 * contracts remain absent because their manifests are intentionally empty.
 */
export type ApplicationRouteOwner =
  | "foundation"
  | "admin-shell"
  | "l5-workspace"
  | "p4-public"
  | "p4-admin"
  | "p5-public"
  | "p5-admin"
  | "p6-admin";

export type ApplicationRoutePlane = "foundation" | "public" | "admin";

export interface ApplicationRouteAuthority {
  readonly owner: ApplicationRouteOwner;
  readonly plane: ApplicationRoutePlane;
  readonly method: string;
  readonly path: string;
}

function authoritiesFor(
  owner: ApplicationRouteOwner,
  plane: ApplicationRoutePlane,
  manifest: readonly RouteManifestEntry[],
): readonly ApplicationRouteAuthority[] {
  return manifest.map((route) => ({ owner, plane, method: route.method, path: route.path }));
}

/**
 * This table is the single method/path authority source for the L1 composition
 * root. Host selection remains injected capability configuration: foundation
 * health is host-agnostic, public routes require their P4/P5 public host, and
 * admin routes require the P3 admin host.
 */
export const APPLICATION_ROUTE_AUTHORITY: readonly ApplicationRouteAuthority[] = [
  ...authoritiesFor("foundation", "foundation", P1_ROUTE_MANIFEST),
  ...authoritiesFor("admin-shell", "admin", P3_ADMIN_ROUTE_MANIFEST),
  ...authoritiesFor("l5-workspace", "admin", L5_WORKSPACE_ROUTE_MANIFEST),
  ...authoritiesFor("p4-public", "public", P4_PUBLIC_ROUTE_MANIFEST),
  ...authoritiesFor("p4-admin", "admin", P4_ADMIN_ROUTE_MANIFEST),
  ...authoritiesFor("p5-public", "public", P5_PUBLIC_ROUTE_MANIFEST),
  ...authoritiesFor("p5-admin", "admin", P5_ADMIN_ROUTE_MANIFEST),
  // Receipt and upload are one optional P5 public capability; P6 owns the upload implementation.
  ...authoritiesFor("p5-public", "public", P6_PUBLIC_ROUTE_MANIFEST),
  ...authoritiesFor("p6-admin", "admin", P6_ADMIN_ROUTE_MANIFEST),
];

function routeTemplatesOverlap(left: string, right: string): boolean {
  const leftSegments = left.split("/").filter(Boolean);
  const rightSegments = right.split("/").filter(Boolean);
  if (leftSegments.length !== rightSegments.length) return false;
  return leftSegments.every((segment, index) => {
    const other = rightSegments[index];
    return other !== undefined && (segment.startsWith(":") || other.startsWith(":") || segment === other);
  });
}

/**
 * Fails before handler construction if changing a manifest would make routing
 * order an authority decision. Parameter templates are checked too, not only
 * identical literal strings.
 */
export function assertApplicationRouteAuthority(): void {
  assertP1RouteManifestIsReadOnly();
  assertP3AdminRouteManifestIsShellOnly();
  assertP4RouteManifestIsScoped();
  assertP5RouteManifestIsScoped();
  assertP6RouteManifestIsScoped();
  assertP7RouteManifestIsUnactivated();
  assertP8RouteManifestIsUnactivated();

  for (let leftIndex = 0; leftIndex < APPLICATION_ROUTE_AUTHORITY.length; leftIndex += 1) {
    const left = APPLICATION_ROUTE_AUTHORITY[leftIndex];
    if (left === undefined) continue;
    for (let rightIndex = leftIndex + 1; rightIndex < APPLICATION_ROUTE_AUTHORITY.length; rightIndex += 1) {
      const right = APPLICATION_ROUTE_AUTHORITY[rightIndex];
      if (
        right !== undefined
        && left.method === right.method
        && routeTemplatesOverlap(left.path, right.path)
      ) {
        throw new Error(`Application composition must have one owner for ${left.method} ${left.path}.`);
      }
    }
  }
}

function matchesRouteTemplate(pathname: string, template: string): boolean {
  const actual = pathname.split("/").filter(Boolean);
  const expected = template.split("/").filter(Boolean);
  return actual.length === expected.length && expected.every((segment, index) => {
    const value = actual[index];
    return value !== undefined && (segment.startsWith(":") ? value.length > 0 : value === segment);
  });
}

/** Returns one owner only when the request method/path exactly matches an active L1 authority row. */
export function applicationRouteOwnerForRequest(method: string, pathname: string): ApplicationRouteOwner | undefined {
  const matching = APPLICATION_ROUTE_AUTHORITY.filter((route) => route.method === method && matchesRouteTemplate(pathname, route.path));
  if (matching.length > 1) {
    throw new Error(`Application composition found multiple owners for ${method} ${pathname}.`);
  }
  return matching[0]?.owner;
}
