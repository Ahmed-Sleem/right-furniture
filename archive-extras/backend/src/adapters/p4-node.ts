import type { AdminShellRequestHandler } from "../security/admin-shell.js";
import type { AdminSecurityConfigInput } from "../security/admin-security.js";
import {
  createP4AdminRequestHandler,
  type P4AdminHandlerDependencies,
  type P4AdminHandlerOptions,
} from "../workflows/p4-admin.js";
import {
  createP4PublicRequestHandler,
  type P4PublicHandlerDependencies,
  type P4PublicRequestHandler,
} from "../workflows/p4-public.js";
import type { P4WorkflowConfigInput } from "../workflows/p4-config.js";

/** Node Fetch seams for P4 synthetic tests. They start no listener and mount no route. */
export function createNodeP4PublicHandler(
  workflowConfig: P4WorkflowConfigInput,
  dependencies: P4PublicHandlerDependencies,
): P4PublicRequestHandler {
  return createP4PublicRequestHandler(workflowConfig, dependencies);
}

export function createNodeP4AdminHandler(
  adminConfig: AdminSecurityConfigInput,
  workflowConfig: P4WorkflowConfigInput,
  dependencies: P4AdminHandlerDependencies,
  options: P4AdminHandlerOptions = {},
): AdminShellRequestHandler {
  return createP4AdminRequestHandler(adminConfig, workflowConfig, dependencies, options);
}
