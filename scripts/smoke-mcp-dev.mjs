import assert from "node:assert/strict";
const production = process.argv.includes("--production");
const app = production
    ? "https://hissanest.vercel.app"
    : "https://hissanest-dev.vercel.app",
  server = production
    ? "https://hissanest-mcp.vercel.app"
    : "https://hissanest-mcp-dev.vercel.app";
async function check(path, status, body, headers = {}) {
  const r = await fetch(path, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    ...(body && {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", ...headers },
    }),
  });
  console.log(path, r.status);
  assert.equal(r.status, status);
  return r;
}
assert.ok((await (await check(server + "/healthz", 200)).json()).ok);
const metadata = server + "/.well-known/oauth-protected-resource/mcp";
const resource = await (await check(metadata, 200)).json();
assert.deepEqual(resource.authorization_servers, [app]);
assert.equal(resource.resource, server + "/mcp");
const issuer = await (
  await check(app + "/.well-known/oauth-authorization-server", 200)
).json();
assert.equal(issuer.issuer, app);
assert.equal(issuer.registration_endpoint, app + "/oauth/register");
assert.ok(issuer.grant_types_supported.includes("refresh_token"));
assert.deepEqual(
  [...resource.scopes_supported].sort(),
  [...issuer.scopes_supported].sort(),
);
for (const scope of [
  "bills:read",
  "bills:write",
  "staff:read",
  "staff:attendance:read",
  "staff:attendance:write",
  "staff:salary:read",
  "staff:salary:write",
  "alerts:read",
  "settlements:undo",
  "budgets:read",
  "budgets:write",
  "members:remove",
  "reports:read",
  "history:read",
])
  assert.ok(resource.scopes_supported.includes(scope), scope);
await check(issuer.registration_endpoint, 400, {
  redirect_uris: ["https://example.invalid/"],
});
await check(issuer.authorization_endpoint, 200);
const call = { jsonrpc: "2.0", id: 1, method: "tools/list" };
assert.ok(
  (await check(resource.resource, 401, call)).headers
    .get("www-authenticate")
    ?.includes(metadata),
);
await check(resource.resource, 401, call, {
  authorization: "Bearer " + "x".repeat(43),
});
await check(resource.resource, 403, call, {
  origin: "https://untrusted.invalid",
});
for (const method of [
  "resources/list",
  "resources/templates/list",
  "resources/read",
]) {
  await check(resource.resource, 401, {
    ...call,
    method,
    params: method === "resources/read" ? { uri: "hissanest://guide" } : {},
  });
}
const headers = { origin: app, "x-hissanest": "1" };
await check(app + "/oauth/consent", 401, { action: "connections" }, headers);
assert.ok(
  (
    await (
      await check(app + "/api/stay", 200, { action: "authOptions" }, headers)
    ).json()
  ).google,
);
await check(app + "/api/stay", 401, { action: "list" }, headers);
