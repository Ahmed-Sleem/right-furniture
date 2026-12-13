/** Bounded instruction display shape, not recipient authorization or payment verification. No default recipient. */
import * as z from "zod";
import { validateInput } from "../validation.js";
import { normalizeBoundedPlainText } from "./p4-validation.js";
export const instapayInstructionsSchema = z.object({
  version: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/u),
  recipientLabel: z.string().min(1).max(120),
  recipientAddress: z.string().min(1).max(254),
}).strict();
export interface InstapayInstructions { readonly version: string; readonly recipientLabel: string; readonly recipientAddress: string }
export function parseInstapayInstructions(input: unknown): InstapayInstructions {
  const parsed = validateInput(instapayInstructionsSchema, input);
  return { ...parsed, recipientLabel: normalizeBoundedPlainText(parsed.recipientLabel, 1, 120, "recipient label"), recipientAddress: normalizeBoundedPlainText(parsed.recipientAddress, 1, 254, "recipient address") };
}
