import {
  foundationConfigFromProcessEnvironment,
  validateFoundationConfig,
  type FoundationConfigSource,
} from "../config.js";
import {
  createApplicationRequestHandler,
  type ApplicationCompositionDependencies,
  type ApplicationRequestHandler,
} from "../composition.js";

/**
 * Local/Node L1 composition seam. It exposes Fetch handling only; it starts no
 * listener and mounts no business capability unless a complete injected
 * synthetic bundle is supplied.
 */
export function createNodeApplicationHandler(
  source: FoundationConfigSource = foundationConfigFromProcessEnvironment(process.env),
  dependencies: ApplicationCompositionDependencies = {},
): ApplicationRequestHandler {
  return createApplicationRequestHandler(validateFoundationConfig(source), dependencies);
}

/** Backwards-compatible P1 name: no capability means the composition stays fail-closed. */
export function createNodeFoundationHandler(
  source: FoundationConfigSource = foundationConfigFromProcessEnvironment(process.env),
): ApplicationRequestHandler {
  return createNodeApplicationHandler(source);
}
