import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import assert from "node:assert/strict";
export async function verifyClient(
  resource: string,
  token: string,
  send: (r: Request) => Promise<Response>,
) {
  const client = new Client({ name: "test", version: "1" });
  const transport = new StreamableHTTPClientTransport(new URL(resource), {
    requestInit: { headers: { authorization: "Bearer " + token } },
    fetch: (url, init) => send(new Request(url, init)),
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 10);
    assert.ok(tools.every((t) => t.annotations?.readOnlyHint));
    const response = await client.callTool({
      name: "list_stays",
      arguments: {},
    });
    assert.ok(response.structuredContent);
  } finally {
    await client.close();
  }
}
