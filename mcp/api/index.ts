import { gateway } from "../gateway.js";
export default {
  async fetch(req: Request) {
    const secret = process.env.MCP_SERVICE_SECRET;
    if (
      !secret ||
      secret.length < 43 ||
      process.env.VERCEL_ENV !== "production"
    )
      return new Response(null, { status: 503 });
    const origin = req.headers.get("origin");
    const browser =
      origin &&
      ["http://localhost:6274", "http://127.0.0.1:6274"].includes(origin);
    const response =
      browser && req.method === "OPTIONS"
        ? new Response(null, { status: 204 })
        : await gateway(
            "https://hissanest-mcp-dev.vercel.app/mcp",
            "https://hissanest-dev.vercel.app",
            secret,
          )(req);
    if (browser) {
      response.headers.set("access-control-allow-origin", origin);
      response.headers.set("access-control-allow-methods", "GET,POST,OPTIONS");
      response.headers.set(
        "access-control-allow-headers",
        "authorization, content-type, mcp-protocol-version, mcp-session-id",
      );
      response.headers.set("access-control-expose-headers", "www-authenticate");
      response.headers.set("vary", "Origin");
    }
    return response;
  },
};
