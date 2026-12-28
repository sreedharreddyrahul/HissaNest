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
    assert.deepEqual(client.getServerCapabilities()?.resources, {});
    const { resources } = await client.listResources();
    const { resourceTemplates } = await client.listResourceTemplates();
    assert.equal(resourceTemplates.length, fullAccess ? 18 : 8);
    assert.ok(resources.some((r) => r.uri === "hissanest://merchants"));
    assert.ok(resources.some((r) => r.uri.endsWith("/expenses")));
    assert.equal(
      resources.some((r) => r.uri.endsWith("/budgets")),
      fullAccess,
    );
    const guide = await client.readResource({ uri: "hissanest://guide" });
    assert.equal(guide.contents[0].mimeType, "text/markdown");
    const json = await client.readResource({ uri: "hissanest://nests" });
    assert.equal(json.contents[0].mimeType, "application/json");
    assert.ok("text" in json.contents[0]);
    await assert.rejects(client.readResource({ uri: "hissanest://missing" }), {
      code: -32602,
    });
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
    assert.deepEqual(
      JSON.parse(String(json.contents[0].text)),
      response.structuredContent,
    );
  } finally {
    await client.close();
  }
}
