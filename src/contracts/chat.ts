import { z } from "zod";
const context = {
  stay: z.uuid(),
  month: z.iso.date().regex(/^20\d\d-\d\d-01$/),
};
export const chatRequest = z.discriminatedUnion("action", [
  z.strictObject({
    ...context,
    action: z.literal("ask"),
    turn: z.uuid(),
    standardRoute: z.boolean().optional(),
    message: z.string().trim().min(1).max(1500),
    history: z
      .array(
        z.strictObject({
          role: z.enum(["user", "assistant"]),
          content: z.string().min(1).max(2500),
        }),
      )
      .max(6),
  }),
  z.strictObject({
    ...context,
    action: z.enum(["approve", "reject"]),
    id: z.uuid(),
  }),
]);
export const chatReply = z.strictObject({
  text: z.string().min(1).max(5000),
  sources: z.array(z.string()).max(12),
  review: z
    .strictObject({
      id: z.uuid(),
      title: z.string(),
      details: z.array(z.string()),
      expiresAt: z.iso.datetime(),
    })
    .optional(),
  status: z.enum(["APPLIED", "REJECTED", "STALE", "EXPIRED"]).optional(),
});
export type ChatRequest = z.infer<typeof chatRequest>;
export type ChatReply = z.infer<typeof chatReply>;

export type TraceRow = [string, string];
export type ToolResult = {
  type: "result";
  step: number;
  name: string;
  ms: number;
  input: TraceRow[];
  output: TraceRow[];
};
export type ChatEvent =
  | { type: "delta"; text: string }
  | { type: "tool"; name: string; step: number }
  | ToolResult
  | { type: "done"; reply: ChatReply }
  | { type: "error"; status: number };
