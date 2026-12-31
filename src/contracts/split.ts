import { z } from "zod";

export const splitInput = z
  .strictObject({
    mode: z.enum(["shares", "percentage", "amount"]),
    values: z
      .record(z.uuid(), z.int().positive().max(100000000))
      .describe(
        "Map participant UUIDs to whole shares (default 1), percentage basis points (10000 = 100%), or INR paise. Omitted participants divide the remainder equally.",
      ),
  })
  .optional();
export type Split = z.infer<typeof splitInput>;
