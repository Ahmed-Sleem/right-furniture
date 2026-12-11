/** One synthetic instruction policy shared by initial receipts and their unmounted client model. */
import { z } from "zod";
import { validateInput } from "../validation.js";
import { normalizeBoundedPlainText } from "./p4-validation.js";

export const instructionsSchema = z.object({
  version: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/u),
  recipientLabel: z.string().min(1).max(120),
  // A test-domain address is an abstraction, not a real business IPA/QR.
  recipientAddress: z.string().max(254).regex(/^[a-z0-9._-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.test$/u),
}).strict();
export interface L4InstapayInstructions {
  readonly version: string;
  readonly recipientLabel: string;
  readonly recipientAddress: string;
}

export function parseL4InstapayInstructions(input: unknown): L4InstapayInstructions {
  const parsed = validateInput(instructionsSchema, input);
  return { ...parsed, recipientLabel: normalizeBoundedPlainText(parsed.recipientLabel, 1, 120, "recipient label") };
}

