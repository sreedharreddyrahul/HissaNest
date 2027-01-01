import { createHash } from "node:crypto";

export class BodyTooLargeError extends Error {
  constructor() {
    super("Request body too large");
  }
}

export async function readBodyText(
  req: Request,
  maxBytes: number,
): Promise<string> {
  const length = req.headers.get("content-length")?.trim();
  if (length && /^\d+$/.test(length) && Number(length) > maxBytes)
    throw new BodyTooLargeError();
  if (!req.body) return "";
  const reader = req.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let total = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new BodyTooLargeError();
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

export function clientIpHash(req: Request): string {
  const ip = req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  return createHash("sha256")
    .update(ip || "local")
    .digest("hex");
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
