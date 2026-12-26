import { z } from "zod";

export const monthHint =
  "Use month YYYY-MM-01 (first day) or YYYY-MM, e.g. 2026-12-01 or 2026-12 for December 2026.";

// Keep the pattern visible to MCP clients. Normalize before cursor binding,
// review, and idempotency checks. The ledger always receives a first-day date.
export const monthInput = z
  .string()
  .regex(/^20\d{2}-(?:0[1-9]|1[0-2])(?:-01)?$/)
  .describe(monthHint)
  .transform((value) => (value.length === 7 ? value + "-01" : value));

export class ToolError extends Error {
  readonly hint?: string;
  constructor(code: string, hint?: string) {
    super(code);
    this.hint = hint;
  }
}

export function invalidInput(error: z.ZodError): never {
  const field = error.issues[0]?.path[0];
  const hint =
    field === "month"
      ? monthHint
      : field === "stayId"
        ? "Use the stayId UUID returned by list_stays."
        : typeof field === "string"
          ? "Check the " +
            field +
            " field against the tool schema. Omit unused optional fields."
          : "Use only the fields listed in the tool schema. Omit unused optional fields.";
  throw new ToolError("INVALID_INPUT", hint);
}
