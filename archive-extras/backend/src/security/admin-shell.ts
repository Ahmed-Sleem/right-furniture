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

const ADMIN_RESPONSE_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "sandbox; default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=(), payment=()",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};

function defaultCsrfToken(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

function applyAdminResponseHeaders(headers: Headers): void {
  for (const [name, value] of Object.entries(ADMIN_RESPONSE_HEADERS)) {
    headers.set(name, value);
  }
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
): AdminShellRequestHandler {
  const config = validateAdminSecurityConfig(configInput);
  const assertionVerifier = options.assertionVerifier ?? createAccessAssertionVerifier(config);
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
    applyAdminResponseHeaders(context.res.headers);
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

    const assertion = context.req.header(ACCESS_ASSERTION_HEADER);
    const actor = assertion === undefined ? undefined : await assertionVerifier.verify(assertion);
    if (actor === undefined) {
      context.set("errorCategory", "access_denied");
      return safeAdminError(context, "unauthorized", "The request is not authorized.", 401);
    }

    context.set("actor", actor);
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
 * Creates the unmounted, Fetch-only P3 admin shell. It is intentionally not
 * composed into the current public foundation handler or Worker default export.
 */
export function createAdminShellRequestHandler(
  configInput: AdminSecurityConfigInput,
  options: AdminShellOptions = {},
): AdminShellRequestHandler {
  const csrfTokenFactory = options.csrfTokenFactory ?? defaultCsrfToken;
  assertP3AdminRouteManifestIsShellOnly();
  return createProtectedAdminRequestHandler(configInput, options, (app) => {
    app.get("/api/v1/admin/bootstrap", (context) => {
      const actor = context.get("actor");
      if (actor === undefined) {
        context.set("errorCategory", "internal_error");
        return safeAdminError(context, "internal_error", "The request could not be completed.", 500);
      }

      context.header("Set-Cookie", adminCsrfSetCookie(csrfTokenFactory()));
      return context.json({
        data: {
          actor: {
            id: actor.actorId,
            capability: actor.capability,
          },
          csrf_cookie: "issued",
        },
        request_id: context.get("requestId"),
      });
    });
  });
}

/** Allows tests and future adapters to validate one explicit P3 configuration shape. */
export function validatedAdminSecurityConfig(input: AdminSecurityConfigInput): AdminSecurityConfig {
  return validateAdminSecurityConfig(input);
}
