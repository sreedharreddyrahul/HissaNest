import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { service } from "../../src/server/service.ts";
import { responses, type NestRequest } from "../../src/contracts/nest.ts";

test("Google uses one-use browser-bound state, automatic signup and renewable sessions", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.transaction(async (q) => {
    await q.exec(
      readFileSync("prisma/migrations/001_hissanest/migration.sql", "utf8"),
    );
  });
  await db.exec("SET search_path TO hissanest");
  const origin = "https://example.test";
  const handle = service(
    (work) =>
      db.transaction((q) =>
        work(
          async (sql, args) =>
            (await q.query<Record<string, any>>(sql, args)).rows,
        ),
      ),
    origin,
    { clientId: "test", clientSecret: "test-secret" },
  );
  const cookies = new Map<string, string>();
  let subject = "first",
    challenge = "",
    exchanges = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url === "https://oauth2.googleapis.com/token") {
      exchanges++;
      const form = init.body as URLSearchParams;
      assert.equal(
        createHash("sha256")
          .update(form.get("code_verifier")!)
          .digest("base64url"),
        challenge,
      );
      assert.equal(form.get("redirect_uri"), origin + "/");
      return Response.json({ access_token: "test-access" });
    }
    assert.equal(url, "https://openidconnect.googleapis.com/v1/userinfo");
    assert.equal(
      new Headers(init.headers).get("Authorization"),
      "Bearer test-access",
    );
    return Response.json({ sub: subject });
  });
  async function call(data: NestRequest, status = 200) {
    const r = await handle(
      new Request(origin + "/api/stay", {
        method: "POST",
        headers: {
          origin,
          "x-hissanest": "1",
          "content-type": "application/json",
          cookie: [...cookies].map(([k, v]) => k + "=" + v).join("; "),
        },
        body: JSON.stringify(data),
      }),
    );
    assert.equal(r.status, status, data.action);
    for (const value of r.headers.getSetCookie()) {
      const [key, token] = value.split(";")[0].split("=");
      if (key === "__Host-sid" && token)
        assert.match(value, /HttpOnly; Max-Age=2592000; Secure/);
      cookies.set(key, token);
    }
    const body = await r.json();
    if (r.ok) responses[data.action].parse(body);
    else assert.deepEqual(body, { error: status });
    return body;
  }
  async function start() {
    const result = await call({ action: "googleStart", intent: "continue" });
    const url = new URL(result.url);
    assert.equal(url.origin, "https://accounts.google.com");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.ok(!result.url.includes("test-secret"));
    challenge = url.searchParams.get("code_challenge")!;
    return {
      action: "googleFinish",
      code: "test",
      state: url.searchParams.get("state")!,
    } as const;
  }
  await call({ action: "restoreStart" }, 401);
  const signup = await start();
  const verifier = cookies.get("__Host-oauth")!;
  cookies.delete("__Host-oauth");
  await call(signup, 403);
  cookies.set("__Host-oauth", verifier);
  await call({ ...signup, state: "X".repeat(43) }, 403);
  await call(signup);
  cookies.set("__Host-oauth", verifier);
  await call(signup, 403);
  assert.equal(exchanges, 1);
  await call({ action: "restoreStart" });
  await call({ action: "restoreFinish", response: { id: "invalid" } }, 403);
  await call({ action: "restoreFinish", response: { id: "invalid" } }, 403);
  const stay = await call({
    action: "create",
    name: "Birch",
    locality: "Test",
    person: "Lee",
    date: "2025-01-01",
  });

  await db.exec(`UPDATE "Session" SET expires=now()+interval '1 day'`);
  await call({ action: "list" });
  assert.equal(
    (
      await db.query(
        `SELECT 1 FROM "Session" WHERE expires>now()+interval '29 days'`,
      )
    ).rows.length,
    1,
  );
  await call({ action: "logout" });
  await call({ action: "list" }, 401);
  await call(await start());
  assert.equal((await call({ action: "list" }))[0].id, stay.id);
  assert.equal((await db.query('SELECT id FROM "Account"')).rows.length, 1);
  // Reproduce a pre-Google account with an actual ES256 verification key.
  const { publicKey, privateKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const { x, y } = publicKey.export({ format: "jwk" });
  const cose = Buffer.concat([
    Buffer.from("a5010203262001215820", "hex"),
    Buffer.from(x!, "base64url"),
    Buffer.from("225820", "hex"),
    Buffer.from(y!, "base64url"),
  ]);
  const id = Buffer.from("original-key").toString("base64url");
  await db.query(`INSERT INTO "Passkey" SELECT $1,id,$2,0 FROM "Account"`, [
    id,
    cose,
  ]);
  await db.exec(`UPDATE "Account" SET subject='original-owner'`);
  assert.equal((await call({ action: "authOptions" })).legacy, true);
  await call(await start());
  assert.deepEqual(await call({ action: "list" }), []);
  const { challenge: proof } = await call({ action: "restoreStart" });
  const client = Buffer.from(
    JSON.stringify({ type: "webauthn.get", challenge: proof, origin }),
  );
  const auth = Buffer.concat([
    createHash("sha256").update("example.test").digest(),
    Buffer.from([5, 0, 0, 0, 1]),
  ]);
  const signature = sign(
    "sha256",
    Buffer.concat([auth, createHash("sha256").update(client).digest()]),
    privateKey,
  );
  const response = {
    id,
    rawId: id,
    type: "public-key",
    clientExtensionResults: {},
    response: {
      clientDataJSON: client.toString("base64url"),
      authenticatorData: auth.toString("base64url"),
      signature: signature.toString("base64url"),
    },
  };
  await call({ action: "restoreFinish", response });
  await call({ action: "restoreFinish", response }, 403);
  await call({ action: "logout" });
  await call(await start());
  const [restored] = await call({ action: "list" });
  assert.equal(restored.id, stay.id);
  assert.equal(restored.isAdmin, true);
  assert.equal((await call({ action: "authOptions" })).legacy, false);
  await db.exec(`UPDATE "Challenge" SET expires=now()-interval '1 minute'`);
  await call({ action: "restoreStart" }, 403);
});
