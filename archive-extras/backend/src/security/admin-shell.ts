/** One protected admin middleware pipeline; legacy Access and explicit request identity never fall back to each other. */
import { withinReceiptLifetime } from "../notifications/telegram-receipt-session.js";
import { ADMIN_IDENTITY_RESOLVE_DEADLINE_MS, isAdminActorId } from "./admin-contract.js";
import { applyAdminResponseHeaders, type AdminResponseKind } from "./admin-headers.js";
import { Hono } from "hono";

import { safeErrorEnvelope } from "../errors.js";
import { requestIdFromHeader } from "../request-id.js";
import { assertP3AdminRouteManifestIsShellOnly } from "../routes.js";
import {
  ACCESS_ASSERTION_HEADER,
  adminCsrfSetCookie,
  createAccessAssertionVerifier,
  isExpectedAdminRequest,
  validateAdminSecurityConfig,
  validateAdminHostSecurityConfig,
  type AdminHostSecurityConfig,
  type AdminHostSecurityConfigInput,
  type AccessAssertionVerifier,
  type AdminIdentity,
  type AdminSecurityConfig,
  type AdminSecurityConfigInput,
} from "./admin-security.js";
import {
  createSafeAdminRequestLogRecord,
  type AdminLogErrorCategory,
  type SafeAdminRequestLogRecord,
} from "./admin-logging.js";

export interface AdminAppVariables {
  readonly requestId: string;
  readonly actor: AdminIdentity | undefined;
  readonly errorCategory: AdminLogErrorCategory | undefined;
}

export type AdminAppEnvironment = { Variables: AdminAppVariables };

export type AdminShellRequestHandler = (request: Request) => Promise<Response>;
export type AdminRouteRegistrar = (app: Hono<AdminAppEnvironment>) => void;

export interface AdminShellOptions {
  readonly assertionVerifier?: AccessAssertionVerifier;
  readonly csrfTokenFactory?: () => string;
  readonly now?: () => number;
  readonly onSafeRequestLog?: (record: SafeAdminRequestLogRecord) => void;
}

/** Trusted server composition port, not browser-selected identity or an authorization plugin API. */
export interface AdminRequestIdentityPort {
  resolve(request: Request, signal: AbortSignal): Promise<AdminIdentity | undefined>;
}
export interface RequestAuthenticatedAdminShellOptions extends Omit<AdminShellOptions, "assertionVerifier"> {
  readonly identityPort: AdminRequestIdentityPort;
}

function defaultCsrfToken(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

function safeAdminError(
  context: { json: (object: unknown, status: number) => Response; get: (key: "requestId") => string },
  code: "not_found" | "unauthorized" | "internal_error",
  message: string,
  status: number,
): Response {
  return context.json(safeErrorEnvelope(code, message, context.get("requestId")), status);
}

/**
 * Creates one protected admin middleware pipeline. P3 and later unmounted admin
 * seams register their routes here so host/Access/CSRF/logging rules never fork.
 */
export function createProtectedAdminRequestHandler(
  configInput: AdminSecurityConfigInput,
  options: AdminShellOptions,
  registerRoutes: AdminRouteRegistrar,
  responseKind: AdminResponseKind = "api",
): AdminShellRequestHandler {
  const config = validateAdminSecurityConfig(configInput);
  const assertionVerifier = options.assertionVerifier ?? createAccessAssertionVerifier(config);
  return createAdminRequestPipeline(config, options, async (request) => {
    const assertion = request.headers.get(ACCESS_ASSERTION_HEADER);
    return assertion === null ? undefined : await assertionVerifier.verify(assertion);
  }, registerRoutes, responseKind);
}

/** Explicit selected identity; incomplete/mixed configuration cannot fall back to legacy Access. */
export function createRequestAuthenticatedAdminRequestHandler(
  configInput: AdminHostSecurityConfigInput,
  options: RequestAuthenticatedAdminShellOptions,
  registerRoutes: AdminRouteRegistrar,
  responseKind: AdminResponseKind = "api",
): AdminShellRequestHandler {
  const config = validateAdminHostSecurityConfig(configInput);
  if (options === null || typeof options !== "object" || "assertionVerifier" in options
    || options.identityPort === null || typeof options.identityPort !== "object"
    || typeof options.identityPort.resolve !== "function") throw new Error("Explicit request identity is required.");
  // Capture the trusted method once so later accidental port mutation cannot change the selected authority.
  const resolve = options.identityPort.resolve.bind(options.identityPort);
  return createAdminRequestPipeline(config, options, async (request) => {
    try {
      return await withinReceiptLifetime(request.signal, async (signal) => await resolve(request, signal), ADMIN_IDENTITY_RESOLVE_DEADLINE_MS);
    } catch { return undefined; }
  }, registerRoutes, responseKind);
}

function createAdminRequestPipeline(
  config: AdminHostSecurityConfig,
  options: Omit<AdminShellOptions, "assertionVerifier">,
  resolve: (request: Request) => Promise<AdminIdentity | undefined>,
  registerRoutes: AdminRouteRegistrar,
  responseKind: AdminResponseKind,
): AdminShellRequestHandler {
  const now = options.now ?? Date.now;
  const app = new Hono<AdminAppEnvironment>();

  app.use("*", async (context, next) => {
    const startedAt = now();
    const requestId = requestIdFromHeader(context.req.header("X-Request-ID"));
    context.set("requestId", requestId);
    context.header("X-Request-ID", requestId);
    context.set("actor", undefined);
    context.set("errorCategory", undefined);
    await next();
    applyAdminResponseHeaders(context.res.headers, responseKind);
    try {
      const actor = context.get("actor");
      const errorCategory = context.get("errorCategory");
      options.onSafeRequestLog?.(createSafeAdminRequestLogRecord({
        request: context.req.raw,
        requestId,
        status: context.res.status,
        durationMs: now() - startedAt,
        ...(actor === undefined ? {} : { actor }),
        ...(errorCategory === undefined ? {} : { errorCategory }),
      }));
    } catch {
      // Logging must never turn a safe response into an error response.
    }
  });

  app.use("*", async (context, next) => {
    if (!isExpectedAdminRequest(context.req.raw, config)) {
      context.set("errorCategory", "unexpected_host");
      return safeAdminError(context, "not_found", "The requested route does not exist.", 404);
    }

    const identity = await resolve(context.req.raw);
    if (identity === undefined || identity === null || !isAdminActorId(identity.actorId)
      || identity.capability !== "staff" || context.req.raw.signal.aborted) {
      context.set("errorCategory", "access_denied");
      return safeAdminError(context, "unauthorized", "The request is not authorized.", 401);
    }

    context.set("actor", Object.freeze({ actorId: identity.actorId, capability: "staff" }));
    await next();
  });

  registerRoutes(app);

  app.notFound((context) => safeAdminError(context, "not_found", "The requested route does not exist.", 404));
  app.onError((_error, context) => {
    context.set("errorCategory", "internal_error");
    return safeAdminError(context, "internal_error", "The request could not be completed.", 500);
  });

  return async (request) => await app.fetch(request);
}

/**
 * Creates the Fetch-only P3 admin shell. It is reachable only through a
 * complete L1 injected composition bundle, never from the default Worker.
 */
export function createAdminShellRequestHandler(
  configInput: AdminSecurityConfigInput,
  options: AdminShellOptions = {},
): AdminShellRequestHandler {
  return createProtectedAdminRequestHandler(configInput, options, (app) => registerBootstrap(app, options));
}

/** Same bootstrap/CSRF contract, selected through an explicitly required request-identity port. */
export function createRequestAuthenticatedAdminShellRequestHandler(
  configInput: AdminHostSecurityConfigInput,
  options: RequestAuthenticatedAdminShellOptions,
  registerRoutes?: AdminRouteRegistrar,
): AdminShellRequestHandler {
  return createRequestAuthenticatedAdminRequestHandler(configInput, options, (app) => {
    registerBootstrap(app, options);
    registerRoutes?.(app);
  });
}

function registerBootstrap(app: Hono<AdminAppEnvironment>, options: Omit<AdminShellOptions, "assertionVerifier">): void {
  const csrfTokenFactory = options.csrfTokenFactory ?? defaultCsrfToken;
  assertP3AdminRouteManifestIsShellOnly();
  app.get("/api/v1/admin/bootstrap", (context) => {
    const actor = context.get("actor");
    if (actor === undefined) {
      context.set("errorCategory", "internal_error");
      return safeAdminError(context, "internal_error", "The request could not be completed.", 500);
    }
    context.header("Set-Cookie", adminCsrfSetCookie(csrfTokenFactory()));
    return context.json({ data: { actor: { id: actor.actorId, capability: actor.capability }, csrf_cookie: "issued" }, request_id: context.get("requestId") });
  });
}

/** Allows tests and future adapters to validate one explicit P3 configuration shape. */
export function validatedAdminSecurityConfig(input: AdminSecurityConfigInput): AdminSecurityConfig {
  return validateAdminSecurityConfig(input);
}
