import { createAdminSiteRequestHandler } from "./admin-site/handler.js";
import type { AdminSiteBundle } from "./admin-site/contract.js";
import { Hono } from "hono";

import { createFoundationRequestHandler, type FoundationRequestHandler } from "./app.js";
import type { ApplicationRuntimeConfig } from "./config.js";
import { safeErrorEnvelope } from "./errors.js";
import { isExactHttpsHostRequest } from "./http-host.js";
import { requestIdFromHeader } from "./request-id.js";
import {
  applicationRouteOwnerForRequest,
  assertApplicationRouteAuthority,
  type ApplicationRouteOwner,
} from "./routes.js";
import {
  createAdminShellRequestHandler,
  type AdminShellOptions,
  type AdminShellRequestHandler,
} from "./security/admin-shell.js";
import {
  validateAdminSecurityConfig,
  type AdminSecurityConfigInput,
  type AdminSecurityConfig,
} from "./security/admin-security.js";
import {
  createP4AdminRequestHandler,
  type P4AdminHandlerDependencies,
} from "./workflows/p4-admin.js";
import {
  validateP4WorkflowConfig,
  type P4WorkflowConfig,
  type P4WorkflowConfigInput,
} from "./workflows/p4-config.js";
import {
  createP4PublicRequestHandler,
  type P4PublicHandlerDependencies,
  type P4PublicRequestHandler,
} from "./workflows/p4-public.js";
import {
  createP5AdminRequestHandler,
  type P5AdminHandlerDependencies,
} from "./workflows/p5-admin.js";
import {
  validateP5WorkflowConfig,
  type P5WorkflowConfig,
  type P5WorkflowConfigInput,
} from "./workflows/p5-config.js";
import {
  createP5PublicRequestHandler,
  type P5PublicHandlerDependencies,
  type P5PublicRequestHandler,
} from "./workflows/p5-public.js";
import {
  createP6AdminRequestHandler,
  type P6AdminHandlerDependencies,
} from "./workflows/p6-admin.js";

import { applyPublicResponseHeaders } from "./workflows/public-http.js";
import { isP6PublicProofComplete } from "./workflows/p6-public.js";

/** One Fetch surface for the explicitly injected application composition. */
export type ApplicationRequestHandler = (request: Request) => Promise<Response>;

/**
 * This is intentionally an injected security seam, not a deployment binding.
 * L2 owns the real Worker configuration and adapters.
 */
export interface ApplicationAdminCapability {
  readonly config: AdminSecurityConfigInput;
  readonly options?: AdminShellOptions;
}

/** P4 mounts only when both its public and protected halves are injected. */
export interface ApplicationP4Capability {
  readonly config: P4WorkflowConfigInput;
  readonly publicDependencies: P4PublicHandlerDependencies;
  readonly adminDependencies: P4AdminHandlerDependencies;
}

/** P5 mounts only when both quote/order and protected order halves are injected. */
export interface ApplicationP5Capability {
  readonly config: P5WorkflowConfigInput;
  readonly publicDependencies: P5PublicHandlerDependencies;
  readonly adminDependencies: P5AdminHandlerDependencies;
}

/** P6 protected half; optional public upload is paired through the P5 receipt bundle. */
export interface ApplicationP6Capability {
  readonly adminDependencies: P6AdminHandlerDependencies;
}

/**
 * The sole L1 composition input. No configuration is read from globals,
 * process environment, Worker bindings, browser state, or a provider client.
 * P7/P8 deliberately do not appear here because their route manifests remain
 * empty until their later phase/owner gates. L5 has its own opt-in protected
 * code-only workspace bundle, not a P8 manifest or default activation.
 */
export interface ApplicationCompositionDependencies {
  readonly admin?: ApplicationAdminCapability;
  readonly p4?: ApplicationP4Capability;
  readonly p5?: ApplicationP5Capability;
  readonly p6?: ApplicationP6Capability;
  readonly workspace?: AdminSiteBundle;
}

interface MountedP4Capability {
  readonly publicHost: string;
  readonly publicHandler: P4PublicRequestHandler;
  readonly adminHandler: AdminShellRequestHandler;
}

interface MountedP5Capability {
  readonly publicHost: string;
  readonly publicHandler: P5PublicRequestHandler;
  readonly adminHandler: AdminShellRequestHandler;
}

interface MountedP6Capability {
  readonly adminHandler: AdminShellRequestHandler;
}

interface CompositionState {
  readonly foundation: FoundationRequestHandler;
  readonly adminConfig: AdminSecurityConfig | undefined;
  readonly adminShell: AdminShellRequestHandler | undefined;
  readonly workspace: AdminShellRequestHandler | undefined;
  readonly p4Config: P4WorkflowConfig | undefined;
  readonly p4: MountedP4Capability | undefined;
  readonly p5Config: P5WorkflowConfig | undefined;
  readonly p5: MountedP5Capability | undefined;
  readonly p6: MountedP6Capability | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

/** Shape validation prevents a half-injected handler from becoming a 500 route. */
function hasMethods(value: unknown, methods: readonly string[]): boolean {
  return isRecord(value) && methods.every((method) => typeof value[method] === "function");
}

const P4_PUBLIC_REPOSITORY_METHODS = ["createConsultation", "submitSubscriber"] as const;
const P4_ADMIN_REPOSITORY_METHODS = [
  "listConsultations", "getConsultation", "contactConsultation", "scheduleFollowUp", "addConsultationNote",
  "createOrRescheduleAppointment", "cancelAppointment", "completeConsultation", "closeConsultation",
  "aggregateWorkflow", "searchSubscribers", "exportSubscribers",
] as const;
const P5_PUBLIC_REPOSITORY_METHODS = ["quote", "createOrder"] as const;
const P5_ADMIN_REPOSITORY_METHODS = [
  "listOrders", "getOrder", "contactOrder", "confirmOrder", "completeOrder", "cancelOrder",
  "confirmCodCollection", "listCustomers", "getCustomer", "aggregateOrders",
] as const;

function isP4CapabilityComplete(capability: ApplicationP4Capability): boolean {
  return isRecord(capability.publicDependencies)
    && isRecord(capability.adminDependencies)
    && hasMethods(capability.publicDependencies.repository, P4_PUBLIC_REPOSITORY_METHODS)
    && hasMethods(capability.publicDependencies.turnstileVerifier, ["verify"])
    && hasMethods(capability.adminDependencies.repository, P4_ADMIN_REPOSITORY_METHODS);
}

function isP5CapabilityComplete(capability: ApplicationP5Capability): boolean {
  return isRecord(capability.publicDependencies)
    && isRecord(capability.adminDependencies)
    && hasMethods(capability.publicDependencies.repository, P5_PUBLIC_REPOSITORY_METHODS)
    && hasMethods(capability.publicDependencies.turnstileVerifier, ["verify"])
    && hasMethods(capability.publicDependencies.quoteTokens, ["issue", "verify"])
    && (capability.publicDependencies.instapayProof === undefined || isP6PublicProofComplete(capability.publicDependencies.instapayProof))
    && hasMethods(capability.adminDependencies.repository, P5_ADMIN_REPOSITORY_METHODS);
}

function isP6CapabilityComplete(capability: ApplicationP6Capability): boolean {
  const workflow = isRecord(capability) && isRecord(capability.adminDependencies) ? capability.adminDependencies.workflow : undefined;
  return isRecord(workflow)
    && typeof workflow.listReviewAttempts === "function"
    && typeof workflow.getReviewAttempt === "function"
    && typeof workflow.readPrivateProof === "function"
    && typeof workflow.confirmInstapay === "function"
    && typeof workflow.rejectInstapay === "function";
}

function genericResponseHeaders(requestId: string): Headers {
  const headers = new Headers({ "X-Request-ID": requestId });
  applyPublicResponseHeaders(headers);
  return headers;
}

function unavailable(request: Request): Response {
  const requestId = requestIdFromHeader(request.headers.get("X-Request-ID") ?? undefined);
  return Response.json(
    safeErrorEnvelope("service_unavailable", "The service is not configured for this environment.", requestId),
    {
      status: 503,
      headers: genericResponseHeaders(requestId),
    },
  );
}

function notFound(request: Request): Response {
  const requestId = requestIdFromHeader(request.headers.get("X-Request-ID") ?? undefined);
  return Response.json(
    safeErrorEnvelope("not_found", "The requested route does not exist.", requestId),
    {
      status: 404,
      headers: genericResponseHeaders(requestId),
    },
  );
}

/** A known business path never crosses a configured host boundary. */
function hasExpectedHost(request: Request, host: string | undefined): boolean {
  return host === undefined || isExactHttpsHostRequest(request, host);
}

function validatedAdminCapability(capability: ApplicationAdminCapability | undefined): AdminSecurityConfig | undefined {
  if (capability === undefined) return undefined;
  try {
    return validateAdminSecurityConfig(capability.config);
  } catch {
    return undefined;
  }
}

function validatedP4Capability(capability: ApplicationP4Capability | undefined): P4WorkflowConfig | undefined {
  if (capability === undefined) return undefined;
  try {
    return validateP4WorkflowConfig(capability.config);
  } catch {
    return undefined;
  }
}

function validatedP5Capability(capability: ApplicationP5Capability | undefined): P5WorkflowConfig | undefined {
  if (capability === undefined) return undefined;
  try {
    return validateP5WorkflowConfig(capability.config);
  } catch {
    return undefined;
  }
}

function mountP4(
  capability: ApplicationP4Capability | undefined,
  admin: ApplicationAdminCapability | undefined,
  config: P4WorkflowConfig | undefined,
): MountedP4Capability | undefined {
  if (capability === undefined || admin === undefined || config === undefined || !isP4CapabilityComplete(capability)) return undefined;
  try {
    const adminOptions = admin.options === undefined ? {} : { admin: admin.options };
    return {
      publicHost: config.expectedPublicHost,
      publicHandler: createP4PublicRequestHandler(capability.config, capability.publicDependencies),
      adminHandler: createP4AdminRequestHandler(admin.config, capability.config, capability.adminDependencies, adminOptions),
    };
  } catch {
    return undefined;
  }
}

function mountP5(
  capability: ApplicationP5Capability | undefined,
  admin: ApplicationAdminCapability | undefined,
  config: P5WorkflowConfig | undefined,
  protectedProof: ApplicationP6Capability | undefined,
): MountedP5Capability | undefined {
  if (capability === undefined || admin === undefined || config === undefined || !isP5CapabilityComplete(capability)) return undefined;
  const proof = capability.publicDependencies.instapayProof;
  if (proof !== undefined && (protectedProof == null || !isP6CapabilityComplete(protectedProof)
    || proof.workflow !== protectedProof.adminDependencies.workflow)) return undefined;
  try {
    const adminOptions = admin.options === undefined ? {} : { admin: admin.options };
    return {
      publicHost: config.expectedPublicHost,
      publicHandler: createP5PublicRequestHandler(capability.config, capability.publicDependencies),
      adminHandler: createP5AdminRequestHandler(admin.config, capability.config, capability.adminDependencies, adminOptions),
    };
  } catch {
    return undefined;
  }
}

function mountP6(
  capability: ApplicationP6Capability | undefined,
  admin: ApplicationAdminCapability | undefined,
): MountedP6Capability | undefined {
  if (capability === undefined || admin === undefined || !isP6CapabilityComplete(capability)) return undefined;
  try {
    const adminOptions = admin.options === undefined ? {} : { admin: admin.options };
    return {
      adminHandler: createP6AdminRequestHandler(admin.config, capability.adminDependencies, adminOptions),
    };
  } catch {
    return undefined;
  }
}

function createCompositionState(
  foundationConfig: ApplicationRuntimeConfig,
  dependencies: ApplicationCompositionDependencies,
): CompositionState {
  assertApplicationRouteAuthority();

  const adminConfig = validatedAdminCapability(dependencies.admin);
  const p4Config = validatedP4Capability(dependencies.p4);
  const p5Config = validatedP5Capability(dependencies.p5);
  let adminShell: AdminShellRequestHandler | undefined;
  if (dependencies.admin !== undefined && adminConfig !== undefined) {
    try {
      adminShell = createAdminShellRequestHandler(dependencies.admin.config, dependencies.admin.options);
    } catch {
      adminShell = undefined;
    }
  }

  const p5 = mountP5(dependencies.p5, dependencies.admin, p5Config, dependencies.p6);
  let workspace: AdminShellRequestHandler | undefined;
  if (dependencies.workspace !== undefined && dependencies.admin !== undefined && adminShell !== undefined && p5 !== undefined) {
    try { workspace = createAdminSiteRequestHandler(dependencies.admin.config, dependencies.admin.options ?? {}, dependencies.workspace); }
    catch { workspace = undefined; }
  }
  return {
    foundation: createFoundationRequestHandler(foundationConfig),
    workspace,
    adminConfig,
    adminShell,
    p4Config,
    p4: mountP4(dependencies.p4, dependencies.admin, p4Config),
    p5Config,
    p5,
    p6: mountP6(dependencies.p6, dependencies.admin),
  };
}

function dispatchKnownRoute(
  owner: ApplicationRouteOwner,
  request: Request,
  state: CompositionState,
): Promise<Response> | Response {
  switch (owner) {
    case "foundation":
      return state.foundation(request);
    case "l5-workspace":
      if (!hasExpectedHost(request, state.adminConfig?.expectedAdminHost)) return notFound(request);
      return state.workspace === undefined ? unavailable(request) : state.workspace(request);
    case "admin-shell":
      if (!hasExpectedHost(request, state.adminConfig?.expectedAdminHost)) return notFound(request);
      return state.adminShell === undefined ? unavailable(request) : state.adminShell(request);
    case "p4-public":
      if (!hasExpectedHost(request, state.p4Config?.expectedPublicHost)) return notFound(request);
      return state.p4 === undefined ? unavailable(request) : state.p4.publicHandler(request);
    case "p4-admin":
      if (!hasExpectedHost(request, state.adminConfig?.expectedAdminHost)) return notFound(request);
      return state.p4 === undefined ? unavailable(request) : state.p4.adminHandler(request);
    case "p5-public":
      if (!hasExpectedHost(request, state.p5Config?.expectedPublicHost)) return notFound(request);
      return state.p5 === undefined ? unavailable(request) : state.p5.publicHandler(request);
    case "p5-admin":
      if (!hasExpectedHost(request, state.adminConfig?.expectedAdminHost)) return notFound(request);
      return state.p5 === undefined ? unavailable(request) : state.p5.adminHandler(request);
    case "p6-admin":
      if (!hasExpectedHost(request, state.adminConfig?.expectedAdminHost)) return notFound(request);
      return state.p6 === undefined ? unavailable(request) : state.p6.adminHandler(request);
  }
}

/**
 * Creates the one L1 Hono composition root. It has no default business
 * capability: a caller must inject a complete capability bundle through its owning adapter.
 * A capability that is absent, malformed, or incompletely paired with the
 * protected admin boundary returns only the generic unavailable envelope.
 */
export function createApplicationRequestHandler(
  foundationConfig: ApplicationRuntimeConfig,
  dependencies: ApplicationCompositionDependencies = {},
): ApplicationRequestHandler {
  const state = createCompositionState(foundationConfig, dependencies);
  const app = new Hono();

  app.all("*", async (context) => {
    const owner = applicationRouteOwnerForRequest(context.req.method, new URL(context.req.raw.url).pathname);
    if (owner === undefined) return notFound(context.req.raw);
    return await dispatchKnownRoute(owner, context.req.raw, state);
  });

  return async (request) => await app.fetch(request);
}
