import { Hono } from "hono";

import type { ApplicationRuntimeConfig } from "./config.js";
import { safeErrorEnvelope } from "./errors.js";
import { requestIdFromHeader } from "./request-id.js";
import { assertP1RouteManifestIsReadOnly } from "./routes.js";

interface AppVariables {
  readonly config: ApplicationRuntimeConfig;
  readonly requestId: string;
}

type AppEnvironment = { Variables: AppVariables };

export type FoundationRequestHandler = (request: Request) => Promise<Response>;

/**
 * Builds the sole P1 HTTP application. Its configuration is already validated
 * by an adapter, and the manifest assertion makes a write route fail fast.
 */
export function createFoundationRequestHandler(config: ApplicationRuntimeConfig): FoundationRequestHandler {
  assertP1RouteManifestIsReadOnly();

  const app = new Hono<AppEnvironment>();

  app.use("*", async (context, next) => {
    const requestId = requestIdFromHeader(context.req.header("X-Request-ID"));
    context.set("config", config);
    context.set("requestId", requestId);
    context.header("X-Request-ID", requestId);
    context.header("Cache-Control", "no-store");
    await next();
  });

  app.get("/api/v1/health", (context) => {
    const requestId = context.get("requestId");
    return context.json({
      data: {
        status: "ok",
        phase: "p1-foundation",
      },
      request_id: requestId,
    });
  });

  app.notFound((context) => {
    const requestId = context.get("requestId");
    return context.json(
      safeErrorEnvelope("not_found", "The requested route does not exist.", requestId),
      404,
    );
  });

  app.onError((_error, context) => {
    const requestId = context.get("requestId");
    return context.json(
      safeErrorEnvelope("internal_error", "The request could not be completed.", requestId),
      500,
    );
  });

  return async (request) => await app.fetch(request);
}
