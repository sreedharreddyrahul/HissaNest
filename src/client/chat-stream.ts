import type { ChatEvent } from "../contracts/chat.ts";

export async function readChat(
  response: Response,
  update: (
    event: Extract<ChatEvent, { type: "delta" | "tool" | "result" }>,
  ) => void,
): Promise<Extract<ChatEvent, { type: "done" | "error" }>> {
  if (!response.ok) return { type: "error", status: response.status };
  if (!response.headers.get("content-type")?.includes("application/x-ndjson"))
    return { type: "done", reply: await response.json() };
  if (!response.body) throw Error("Missing answer");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw Error("Interrupted answer");
      buffer += value;
      if (buffer.length > 131072) throw Error("Response too large");
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        const event: ChatEvent = JSON.parse(line);
        if (event.type === "done" || event.type === "error") return event;
        update(event);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
