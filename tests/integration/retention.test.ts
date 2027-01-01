import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pruneMcp } from "../../src/server/issuer.ts";
import { pruneAudit, pruneAuthState } from "../../src/server/retention.ts";
import type { Query } from "../../src/server/db.ts";

test("audit expiry keeps two calendar months in India across New Year and leap day", async () => {
  const db = new PGlite();
  const q: Query = async (sql, values) =>
    (await db.query<Record<string, any>>(sql, values)).rows;
  try {
    await db.exec(`
      SET TIME ZONE 'America/New_York';
      CREATE SCHEMA hissanest;
      CREATE TABLE hissanest.audit_event (happened timestamptz);
      INSERT INTO hissanest.audit_event VALUES
        ('2023-11-30 18:29:59.999999Z'), ('2023-11-30 18:30Z'),
        ('2024-01-01 00:00Z'), ('2024-02-29 12:00Z'), ('2024-03-01 00:00Z');
    `);
    assert.deepEqual(await pruneMcp(q), { tickets: 0, grants: 0 });
    const run = (date: string) => pruneAudit(q, new Date(date));
    assert.equal(await run("2023-12-31T18:29:59Z"), 0);
    assert.equal(await run("2023-12-31T18:30:00Z"), 1);
    assert.equal(await run("2024-01-05T00:00:00Z"), 0);
    assert.equal(await run("2024-03-31T18:29:59Z"), 2);
    assert.equal(await run("2024-03-31T18:30:00Z"), 1);
    assert.equal((await q("SELECT * FROM hissanest.audit_event")).length, 1);
  } finally {
    await db.close();
  }
});

test("pruneAuthState and pruneMcp remove expired credentials and preserve reusable client IDs", async () => {
  const db = new PGlite();
  const q: Query = async (sql, values) =>
    (await db.query<Record<string, any>>(sql, values)).rows;
  try {
    for (const dir of readdirSync("prisma/migrations")
      .filter((d) => /^\d+_/.test(d))
      .sort())
      await db.exec(
        readFileSync("prisma/migrations/" + dir + "/migration.sql", "utf8"),
      );
    const [account] = await q(
      `INSERT INTO hissanest."Account"(subject) VALUES('google:ret') RETURNING id`,
    );
    const [stay] = await q(
      `INSERT INTO hissanest."Stay"(name) VALUES('Home') RETURNING id`,
    );
    const [member] = await q(
      `INSERT INTO hissanest."StayMember"("stayId","displayName") VALUES($1,'M') RETURNING id`,
      [stay.id],
    );
    await q(
      `INSERT INTO hissanest."Session" VALUES ('s-old',$1,now()-interval '1 minute'),('s-new',$1,now()+interval '1 hour')`,
      [account.id],
    );
    await q(
      `INSERT INTO hissanest."Challenge" VALUES ('c-old','x',false,now()-interval '1 minute'),('c-new','x',false,now()+interval '1 hour')`,
    );
    await q(
      `INSERT INTO hissanest."Throttle" VALUES ('t-old',1,now()-interval '1 minute'),('t-new',1,now()+interval '1 hour')`,
    );
    await q(
      `INSERT INTO hissanest."Invite" VALUES ('i-old',$1,$2,now()-interval '1 minute')`,
      [stay.id, member.id],
    );
    assert.deepEqual(await pruneAuthState(q), {
      sessions: 1,
      challenges: 1,
      throttles: 1,
      invites: 1,
    });
    assert.equal((await q('SELECT * FROM hissanest."Session"')).length, 1);
    assert.equal((await q('SELECT * FROM hissanest."Challenge"')).length, 1);
    assert.equal((await q('SELECT * FROM hissanest."Throttle"')).length, 1);
    assert.equal((await q('SELECT * FROM hissanest."Invite"')).length, 0);

    await q(
      `INSERT INTO hissanest.mcp_client(id,can_refresh,label,redirects,created) VALUES
        ('hn-old-orphan',true,'Old',ARRAY['http://localhost:6274/oauth/callback'],now()-interval '25 hours'),
        ('hn-fresh-orphan',true,'Fresh',ARRAY['http://localhost:6274/oauth/callback'],now()-interval '1 hour'),
        ('hn-old-used',true,'Used',ARRAY['http://localhost:6274/oauth/callback'],now()-interval '25 hours'),
        ('hissanest-inspector',true,'Inspector',ARRAY['http://localhost:6274/oauth/callback'],now()-interval '30 days'),
        ('hissanest-inspector-dev',true,'Inspector Dev',ARRAY['http://localhost:6274/oauth/callback'],now()-interval '30 days')`,
    );
    const [expiredGrant] = await q(
      `INSERT INTO hissanest.mcp_grant(account,client,resource,scopes,stays,challenge,redirect,access,expires,refresh_until)
       VALUES($1,'hn-old-orphan','https://hissanest-dev.vercel.app/mcp',ARRAY['stays:read'],ARRAY[]::uuid[],'ch','r','a1',now()-interval '1 hour',now()-interval '1 minute') RETURNING id`,
      [account.id],
    );
    const [renewableGrant] = await q(
      `INSERT INTO hissanest.mcp_grant(account,client,resource,scopes,stays,challenge,redirect,access,expires,refresh_until)
       VALUES($1,'hn-old-used','https://hissanest-dev.vercel.app/mcp',ARRAY['stays:read'],ARRAY[]::uuid[],'ch','r','a2',now()-interval '1 hour',now()+interval '1 day') RETURNING id`,
      [account.id],
    );
    await q(
      `INSERT INTO hissanest.mcp_ticket VALUES ('tk-old',$1,'d',now()-interval '1 second'),('tk-new',$1,'d',now()+interval '30 seconds')`,
      [renewableGrant.id],
    );
    assert.deepEqual(await pruneMcp(q), { tickets: 1, grants: 1 });
    assert.deepEqual(
      (await q("SELECT id FROM hissanest.mcp_grant")).map((r) => r.id),
      [renewableGrant.id],
    );
    assert.ok(expiredGrant.id !== renewableGrant.id);
    assert.deepEqual(
      (await q("SELECT id FROM hissanest.mcp_client ORDER BY id")).map(
        (r) => r.id,
      ),
      [
        "hissanest-inspector",
        "hissanest-inspector-dev",
        "hn-fresh-orphan",
        "hn-old-orphan",
        "hn-old-used",
      ],
    );
    assert.deepEqual(
      (await q("SELECT hash FROM hissanest.mcp_ticket")).map((r) => r.hash),
      ["tk-new"],
    );
  } finally {
    await db.close();
  }
});

test("only an explicitly designated backend can use ordinary table privileges under RLS", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE SCHEMA hissanest;
 CREATE TABLE hissanest."Account"(id int);
 ALTER TABLE hissanest."Account" ENABLE ROW LEVEL SECURITY;
 INSERT INTO hissanest."Account" VALUES(1);
 CREATE ROLE hissanest_runtime;
 CREATE ROLE outsider;
 GRANT USAGE ON SCHEMA hissanest TO hissanest_runtime,outsider;
 GRANT SELECT, INSERT ON hissanest."Account" TO hissanest_runtime,outsider;
 SET hn.runtime_role='hissanest_runtime';`);
    const sql = readFileSync(
      "prisma/migrations/026_server_policy/migration.sql",
      "utf8",
    );
    await db.exec(sql);
    await db.exec(sql);
    await db.exec(
      'SET ROLE hissanest_runtime; INSERT INTO hissanest."Account" VALUES(2)',
    );
    assert.equal(
      (await db.query('SELECT * FROM hissanest."Account"')).rows.length,
      2,
    );
    await db.exec("RESET ROLE; SET ROLE outsider");
    assert.equal(
      (await db.query('SELECT * FROM hissanest."Account"')).rows.length,
      0,
    );
    await assert.rejects(db.exec('INSERT INTO hissanest."Account" VALUES(3)'));
  } finally {
    await db.close();
  }
});
