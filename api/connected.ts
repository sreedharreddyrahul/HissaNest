import { postgres } from "../src/server/db.js";
import { issuer, mcpOrigins } from "../src/server/issuer.js";
let handle: ReturnType<typeof issuer>;
export default {
  async fetch(req: Request) {
    const {
      APP_ORIGIN,
      PRISMA_CONNECTION_STRING,
      MCP_SERVICE_VERIFIER,
      VERCEL_ENV,
    } = process.env;
    if (
      VERCEL_ENV !== "production" ||
      !MCP_SERVICE_VERIFIER ||
      !APP_ORIGIN ||
      !mcpOrigins.has(APP_ORIGIN) ||
      new URL(req.url).origin !== APP_ORIGIN ||
      !PRISMA_CONNECTION_STRING
    )
      return new Response(null, { status: 404 });
    handle ??= issuer(
      postgres(PRISMA_CONNECTION_STRING).tx,
      APP_ORIGIN,
      MCP_SERVICE_VERIFIER,
    );
    const response = await handle(req);
    const origin = req.headers.get("origin");
    if (
      origin &&
      ["http://localhost:6274", "http://127.0.0.1:6274"].includes(origin) &&
      [
        "/oauth/register",
        "/oauth/token",
        "/oauth/revoke",
        "/.well-known/oauth-authorization-server",
      ].includes(new URL(req.url).pathname)
    ) {
      response.headers.set("access-control-allow-origin", origin);
      response.headers.set("vary", "Origin");
    }
    return response;
  },
};
