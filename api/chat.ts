import { chat, freeModel } from "../src/server/chat.js";
import { postgres } from "../src/server/db.js";
let handle: ReturnType<typeof chat>;
export default {
  async fetch(req: Request) {
    const {
      APP_ORIGIN: origin,
      PRISMA_CONNECTION_STRING: url,
      OPENROUTER_API_KEY: key,
      OPENROUTER_MODEL: model = "z-ai/glm-5.3:free",
      NEST_CHAT_ENABLED,
      MCP_WRITES_ENABLED,
      VERCEL_ENV,
      NEST_CHAT_DAILY_LIMIT,
    } = process.env;
    const enabled = !!(
      origin &&
      url &&
      key &&
      model &&
      NEST_CHAT_ENABLED === "true" &&
      VERCEL_ENV === "production" &&
      [
        "https://hissanest-dev.vercel.app",
        "https://hissanest.vercel.app",
      ].includes(origin) &&
      new URL(req.url).origin === origin
    );
    const writes = MCP_WRITES_ENABLED === "true";
    const limit = Number(NEST_CHAT_DAILY_LIMIT ?? 100);
    if (
      !enabled ||
      !origin ||
      !url ||
      !key ||
      !freeModel(model) ||
      !Number.isSafeInteger(limit) ||
      limit < 1
    )
      return new Response(null, {
        status: 404,
        headers: { "cache-control": "no-store" },
      });
    if (req.method === "GET")
      return Response.json(
        { enabled, writes },
        { headers: { "cache-control": "no-store" } },
      );
    handle ??= chat(postgres(url).tx, {
      origin,
      key,
      model,
      writes,
      dailyLimit: limit,
    });
    return handle(req);
  },
};
