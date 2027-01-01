import { EventSourceParserStream } from "eventsource-parser/stream";
import type { ChatEvent } from "../contracts/chat.ts";

export type Emit = (event: ChatEvent) => void;
export function streamChat(
  run: (emit: Emit, signal: AbortSignal) => Promise<Response>,
  statusOf: (error: unknown) => number,
) {
  const abort = new AbortController();
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit: Emit = (event) => {
        if (!abort.signal.aborted)
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      try {
        const response = await run(emit, abort.signal);
        emit({ type: "done", reply: await response.json() });
      } catch (e) {
        emit({ type: "error", status: statusOf(e) });
      } finally {
        if (!abort.signal.aborted) controller.close();
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(body, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
      "x-content-type-options": "nosniff",
    },
  });
}

const MAX_JSON_BYTES = 524288;
const MAX_SSE_BYTES = 1048576;
const MAX_SSE_EVENTS = 4096;

// Reassemble only public answer text and indexed tool calls. Reasoning and
// provider metadata never become browser events or conversation history.
export async function readCompletion(
  response: Response,
  emit: Emit,
  signal: AbortSignal,
) {
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    const length = response.headers.get("content-length")?.trim();
    if (length && /^\d+$/.test(length) && Number(length) > MAX_JSON_BYTES)
      throw Error("Response too large");
    if (!response.body) throw Error("Missing body");
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let total = 0;
    let text = "";
    const onAbort = () => {
      void reader.cancel().catch(() => {});
    };
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      while (true) {
        signal.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_JSON_BYTES) {
          await reader.cancel().catch(() => {});
          throw Error("Response too large");
        }
        text += decoder.decode(value, { stream: true });
      }
      return JSON.parse(text + decoder.decode());
    } finally {
      signal.removeEventListener("abort", onAbort);
      reader.releaseLock();
    }
  }
  if (!response.body) throw Error("Missing stream");
  let totalBytes = 0;
  const decoder = new TextDecoder("utf-8");
  const byteCap = new TransformStream<Uint8Array, string>({
    transform(chunk, controller) {
      totalBytes += chunk.byteLength;
      if (totalBytes > MAX_SSE_BYTES) {
        controller.error(Error("Stream too large"));
        return;
      }
      controller.enqueue(decoder.decode(chunk, { stream: true }));
    },
    flush(controller) {
      const tail = decoder.decode();
      if (tail) controller.enqueue(tail);
    },
  });
  const events = response.body
    .pipeThrough(byteCap, { signal })
    .pipeThrough(new EventSourceParserStream({ maxBufferSize: 65536 }));
  let content = "",
    finish: string | undefined,
    eventCount = 0;
  const calls: {
    id: string;
    type: string;
    function: { name: string; arguments: string };
  }[] = [];
  for await (const { data } of events) {
    if (++eventCount > MAX_SSE_EVENTS) throw Error("Too many stream events");
    if (data === "[DONE]") {
      if (!finish || Boolean(calls.length) !== (finish === "tool_calls"))
        throw Error("Incomplete answer");
      return {
        choices: [
          {
            finish_reason: finish,
            message: {
              role: "assistant",
              content,
              ...(calls.length ? { tool_calls: calls } : {}),
            },
          },
        ],
      };
    }
    const packet = JSON.parse(data);
    if (packet.error) throw Error("Upstream error");
    const choice = packet.choices?.[0];
    if (!choice) continue;
    if (choice.error) throw Error("Unexpected completion");
    const delta = choice.delta ?? {};
    // Some routes repeat the terminal marker alongside usage statistics.
    if (finish) {
      if (
        delta.content ||
        delta.tool_calls?.length ||
        (choice.finish_reason && choice.finish_reason !== finish)
      )
        throw Error("Unexpected completion");
      continue;
    }
    if (delta.content) {
      if (
        typeof delta.content !== "string" ||
        content.length + delta.content.length > 5000
      )
        throw Error("Invalid text");
      content += delta.content;
      if (!calls.length) emit({ type: "delta", text: delta.content });
    }
    for (const part of delta.tool_calls ?? []) {
      const i = part.index;
      if (!Number.isInteger(i) || i < 0 || i >= 6)
        throw Error("Invalid tool index");
      const call = (calls[i] ??= {
        id: "",
        type: "function",
        function: { name: "", arguments: "" },
      });
      if (part.id) call.id = part.id;
      if (part.type) call.type = part.type;
      call.function.name += part.function?.name ?? "";
      call.function.arguments += part.function?.arguments ?? "";
      if (
        call.function.arguments.length > 8192 ||
        call.function.name.length > 80
      )
        throw Error("Oversized call");
    }
    if (choice.finish_reason) finish = choice.finish_reason;
  }
  throw Error("Interrupted answer");
}
