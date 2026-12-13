import * as z from "zod";

export class InputValidationError extends Error {
  public readonly issues: readonly string[];

  public constructor(issues: readonly string[]) {
    super("Input does not match the expected schema.");
    this.name = "InputValidationError";
    this.issues = issues;
  }
}

/**
 * The shared schema boundary for future routes. It intentionally returns only
 * field paths/codes to callers; submitted values are never embedded in errors.
 */
export function validateInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) {
    return result.data;
  }

  throw new InputValidationError(
    result.error.issues.map((issue) => `${issue.path.join(".") || "body"}:${issue.code}`),
  );
}

export const emptyObjectSchema = z.object({}).strict();
