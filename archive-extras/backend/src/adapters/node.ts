import {
  foundationConfigFromProcessEnvironment,
  validateFoundationConfig,
  type FoundationConfigSource,
} from "../config.js";
import { createFoundationRequestHandler, type FoundationRequestHandler } from "../app.js";

/**
 * Local/Node adapter seam. It exposes Fetch handling only; P1 intentionally
 * does not start a listener or permit a public development endpoint.
 */
export function createNodeFoundationHandler(
  source: FoundationConfigSource = foundationConfigFromProcessEnvironment(process.env),
): FoundationRequestHandler {
  return createFoundationRequestHandler(validateFoundationConfig(source));
}
