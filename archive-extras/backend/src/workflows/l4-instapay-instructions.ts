/** Synthetic backend configuration policy only. The launch browser uses the shared bounded display shape. */
import * as z from "zod";
import { validateInput } from "../validation.js";
import { instapayInstructionsSchema, parseInstapayInstructions, type InstapayInstructions } from "./instapay-instructions.js";
export const instructionsSchema = instapayInstructionsSchema.extend({
  // A test-domain address prevents the unactivated synthetic backend from supplying a real recipient.
  recipientAddress: z.string().max(254).regex(/^[a-z0-9._-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.test$/u),
});
export type L4InstapayInstructions = InstapayInstructions;
export function parseL4InstapayInstructions(input: unknown): L4InstapayInstructions {
  return parseInstapayInstructions(validateInput(instructionsSchema, input));
}
