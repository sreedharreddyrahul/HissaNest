import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ReadResourceRequestSchema,
  McpError,
  ErrorCode,
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { createHash } from "node:crypto";

const MAX_BODY_BYTES = 65536;
async function readBoundedText(
  req: Request,
  maxBytes: number,
): Promise<string | null> {
  const length = req.headers.get("content-length")?.trim();
  if (length && /^\d+$/.test(length) && Number(length) > maxBytes) return null;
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
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

export function gateway(
  resource: string,
  issuer: string,
  secret: string,
  send: (r: Request) => Promise<Response> = fetch,
) {
  const base = new URL(resource).origin,
    metadata = base + "/.well-known/oauth-protected-resource/mcp";
  const scopes = [
    "stays:read",
    "ledger:read",
    "availability:read",
    "reports:read",
    "history:read",
    "bills:read",
    "staff:read",
    "staff:salary:read",
    "staff:attendance:read",
    "alerts:read",
    "budgets:read",
  ];
  if (process.env.MCP_WRITES_ENABLED === "true")
    scopes.push(
      "expenses:write",
      "availability:write",
      "settlements:write",
      "expenses:delete",
      "onboarding:write",
      "members:write",
      "members:remove",
      "bills:write",
      "staff:salary:write",
      "staff:attendance:write",
      "budgets:write",
      "settlements:undo",
    );
  const error = (status: number) =>
    new Response(null, {
      status,
      headers: {
        "cache-control": "no-store",
        ...(status === 401
          ? {
              "www-authenticate": 'Bearer resource_metadata="' + metadata + '"',
            }
          : status === 405
            ? { allow: "POST" }
            : status === 429
              ? { "retry-after": "60" }
              : {}),
      },
    });
  return async (req: Request) => {
    const url = new URL(req.url);
    if (url.origin !== base) return error(403);
    const origin = req.headers.get("origin");
    if (
      origin &&
      ![issuer, "http://localhost:6274", "http://127.0.0.1:6274"].includes(
        origin,
      )
    )
      return error(403);
    if (url.pathname === "/healthz" && req.method === "GET")
      return Response.json({ ok: true, version: 1 });
    if (
      [
        new URL(metadata).pathname,
        "/.well-known/oauth-protected-resource",
      ].includes(url.pathname) &&
      req.method === "GET"
    )
      return Response.json({
        resource,
        authorization_servers: [issuer],
        scopes_supported: scopes,
        bearer_methods_supported: ["header"],
      });
    if (url.pathname !== "/mcp") return error(404);
    if (req.method !== "POST") return error(405);
    const token = req.headers
      .get("authorization")
      ?.match(/^Bearer ([\w-]{43})$/i)?.[1];
    if (!token) return error(401);
    const raw = await readBoundedText(req, MAX_BODY_BYTES);
    if (raw === null) return error(413);
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return Response.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        },
        { status: 400 },
      );
    }
    if (Array.isArray(message))
      return Response.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: "Invalid Request" },
        },
        { status: 400 },
      );
    const call = CallToolRequestSchema.safeParse(message);
    const resourceMethod = [
      "resources/list",
      "resources/templates/list",
      "resources/read",
    ].includes(message?.method);
    const operation = resourceMethod
      ? {
          name: message.method,
          args:
            message.method === "resources/read"
              ? { uri: message.params?.uri }
              : { cursor: message.params?.cursor },
          kind: "resource",
        }
      : call.success
        ? {
            name: call.data.params.name,
            args: call.data.params.arguments ?? {},
          }
        : {
            name: message?.method === "tools/list" ? "tools/list" : "protocol",
            args: {},
          };
    const invoke = (path: string, body: object) =>
      send(
        new Request(issuer + path, {
          method: "POST",
          headers: {
            authorization: "Bearer " + secret,
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
          redirect: "error",
          signal: AbortSignal.timeout(10000),
        }),
      );
    try {
      const digest = createHash("sha256")
        .update(JSON.stringify(operation))
        .digest("hex");
      const exchange = await invoke("/oauth/exchange", {
        token,
        digest,
        resource,
      });
      if (!exchange.ok)
        return error(
          [401, 429].includes(exchange.status) ? exchange.status : 503,
        );
      const { ticket } = await exchange.json();
      async function run() {
        const r = await invoke("/api/internal/mcp/v1", { ticket, operation });
        if (!r.ok) throw Error("Unavailable");
        return r.json();
      }
      const server = new Server(
        { name: "hissanest", version: "1.0.0" },
        { capabilities: { tools: {}, resources: {} } },
      );
      async function readResourceOperation() {
        const result = await run();
        if (result.code)
          throw new McpError(
            ErrorCode.InvalidParams,
            result.code === "STALE_CURSOR"
              ? "Invalid or stale cursor. Restart the list."
              : "Resource unavailable or invalid parameters.",
          );
        return result;
      }
      server.setRequestHandler(
        ListResourcesRequestSchema,
        readResourceOperation,
      );
      server.setRequestHandler(
        ListResourceTemplatesRequestSchema,
        readResourceOperation,
      );
      server.setRequestHandler(
        ReadResourceRequestSchema,
        readResourceOperation,
      );
      server.setRequestHandler(ListToolsRequestSchema, run);
      server.setRequestHandler(CallToolRequestSchema, async () => {
        try {
          const result = await run();
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
            ...(result.code ? { isError: true } : {}),
          };
        } catch {
          return {
            content: [{ type: "text", text: "Unavailable" }],
            isError: true,
          };
        }
      });
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      await server.connect(transport);
      try {
        const response = await transport.handleRequest(req, {
          parsedBody: message,
        });
        response.headers.set("cache-control", "no-store");
        return response;
      } finally {
        await server.close();
      }
    } catch {
      return error(503);
    }
  };
}
