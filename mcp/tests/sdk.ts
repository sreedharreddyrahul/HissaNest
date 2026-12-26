import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import assert from "node:assert/strict";
export async function verifyClient(
  resource: string,
  token: string,
  send: (r: Request) => Promise<Response>,
  fullAccess = false,
) {
  const client = new Client({ name: "test", version: "1" });
  const transport = new StreamableHTTPClientTransport(new URL(resource), {
    requestInit: { headers: { authorization: "Bearer " + token } },
    fetch: (url, init) => send(new Request(url, init)),
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.equal(tools.length, fullAccess ? 39 : 11);
    assert.equal(
      tools.filter((t) => t.annotations?.readOnlyHint).length,
      fullAccess ? 22 : 11,
    );
    const response = await client.callTool({
      name: "list_stays",
      arguments: {},
    });
    assert.ok(response.structuredContent);
  } finally {
    await client.close();
  }
}
