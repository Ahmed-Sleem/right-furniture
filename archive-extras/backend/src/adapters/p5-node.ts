import type { AdminSecurityConfigInput } from "../security/admin-security.js";
import type { AdminShellRequestHandler } from "../security/admin-shell.js";
import {
  createP5AdminRequestHandler,
  type P5AdminHandlerDependencies,
  type P5AdminHandlerOptions,
} from "../workflows/p5-admin.js";
import type { P5WorkflowConfigInput } from "../workflows/p5-config.js";
import {
  createP5PublicRequestHandler,
  type P5PublicHandlerDependencies,
  type P5PublicRequestHandler,
} from "../workflows/p5-public.js";

/** Node Fetch seams for P5 synthetic tests. They start no listener and mount no route. */
export function createNodeP5PublicHandler(
  workflowConfig: P5WorkflowConfigInput,
  dependencies: P5PublicHandlerDependencies,
): P5PublicRequestHandler {
  return createP5PublicRequestHandler(workflowConfig, dependencies);
}

export function createNodeP5AdminHandler(
  adminConfig: AdminSecurityConfigInput,
  workflowConfig: P5WorkflowConfigInput,
  dependencies: P5AdminHandlerDependencies,
  options: P5AdminHandlerOptions = {},
): AdminShellRequestHandler {
  return createP5AdminRequestHandler(adminConfig, workflowConfig, dependencies, options);
}
