import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { service } from "../../src/server/service.ts";
import { responses, type StayRequest } from "../../src/contracts/stay.ts";

test("Google uses one-use browser-bound state, explicit linking and renewable sessions", async (t) => {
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
  async function call(data: StayRequest, status = 200) {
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
  async function start(intent: "signup" | "login" | "link") {
    const result = await call({ action: "googleStart", intent });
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
  await call({ action: "googleStart", intent: "link" }, 401);
  await call(await start("login"), 404);
  const signup = await start("signup");
  const verifier = cookies.get("__Host-oauth")!;
  cookies.delete("__Host-oauth");
  await call(signup, 403);
  cookies.set("__Host-oauth", verifier);
  await call({ ...signup, state: "X".repeat(43) }, 403);
  await call(signup);
  cookies.set("__Host-oauth", verifier);
  await call(signup, 403);
  assert.equal(exchanges, 2);
  const stay = await call({
    action: "create",
    name: "Birch",
    locality: "Test",
    person: "Lee",
    date: "2025-01-01",
  });
  await call({ action: "beginBackup" });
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
  await db.exec(`UPDATE "Account" SET subject='legacy-random-id'`);
  assert.deepEqual(await call(await start("link")), { linked: true });
  subject = "second";
  await call(await start("link"), 409);
  await call({ action: "logout" });
  await call({ action: "list" }, 401);
  subject = "first";
  await call(await start("login"));
  assert.equal((await call({ action: "list" }))[0].id, stay.id);
  await db.exec(`UPDATE "Challenge" SET expires=now()-interval '1 minute'`);
  await call({ action: "beginBackup" }, 403);
  await call({ action: "googleStart", intent: "link" }, 403);
});
