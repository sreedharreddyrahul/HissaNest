import { mutate, readExpenses, readTransfers } from "./ledger.ts";
import { authorize, googleSubject, type Google } from "./google.ts";
import { appName } from "../shared/brand.ts";
import { createHash, randomBytes } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { stayRequest } from "../contracts/stay.ts";
import type { Transaction, Query } from "./db.ts";
const token = () => randomBytes(32).toString("base64url");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
class Problem extends Error {
  status: number;
  constructor(status = 403) {
    super();
    this.status = status;
  }
}
function check(ok: unknown, status = 403): asserts ok {
  if (!ok) throw new Problem(status);
}
async function addPerson(
  q: Query,
  id: string,
  person: string,
  start: string,
  role: string,
  account: string | null,
) {
  const [m] = await q(
    'INSERT INTO "StayMember" ("stayId","displayName","accountId","isAdmin") VALUES ($1,$2,$3,$4) RETURNING id',
    [id, person, account, !!account],
  );
  await q(
    'INSERT INTO "MembershipPeriod" ("stayId","memberId","startsOn",responsibility) VALUES ($1,$2,$3,$4)',
    [id, m.id, start, role],
  );
  return m.id;
}
async function invite(q: Query, id: string, member: string) {
  const code = token();
  const result = await q(
    `INSERT INTO "Invite" SELECT $1,"stayId",id,now()+interval '48 hours' FROM "StayMember" WHERE "stayId"=$2 AND id=$3 AND "accountId" IS NULL ON CONFLICT ("stayId","memberId") DO UPDATE SET hash=excluded.hash,expires=excluded.expires RETURNING hash`,
    [hash(code), id, member],
  );
  check(result.length);
  return { code };
}
export function service(tx: Transaction, origin: string, google?: Google) {
  const rpID = new URL(origin).hostname;
  const secure = origin.startsWith("https:");
  if (
    !secure &&
    origin !== "http://localhost:4390" &&
    origin !== "http://localhost:4391"
  )
    throw Error("Invalid configuration");
  const scopedHash = (value: string) => hash(origin + "|" + value);
  const prefix = secure
    ? "__Host-"
    : origin === "http://localhost:4391"
      ? "prisma-"
      : "";
  return async (req: Request) => {
    const headers = new Headers({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    const reply = (result: unknown, status = 200) =>
      Response.json(result, { status, headers });
    const cookie = (key: string, value: string, seconds: number) =>
      headers.append(
        "Set-Cookie",
        prefix +
          key +
          "=" +
          value +
          "; Path=/; SameSite=Strict; HttpOnly; Max-Age=" +
          seconds +
          (secure ? "; Secure" : ""),
      );
    const get = (key: string) =>
      req.headers
        .get("cookie")
        ?.split(/;\s*/)
        .find((v) => v.startsWith(prefix + key + "="))
        ?.split("=")[1] || "";
    let operation = "request";
    try {
      check(
        req.method === "POST" &&
          req.headers.get("origin") === origin &&
          req.headers.get("content-type") === "application/json" &&
          req.headers.get("x-hissanest") === "1",
      );
      check(Number(req.headers.get("content-length")) <= 32768, 413);
      const raw = await req.text();
      check(raw.length <= 32768, 413);
      const parsed = stayRequest.safeParse(JSON.parse(raw));
      check(parsed.success, 400);
      const b = parsed.data;
      operation = b.action;
      const sid = scopedHash(get("sid"));
      if (b.action === "authOptions") return reply({ google: !!google });
      if (b.action === "preview") {
        const [details] = await tx((q) =>
          q(
            `SELECT s.name AS stay, admin."displayName" AS inviter, m."displayName" AS person
          FROM "Invite" i JOIN "Stay" s ON s.id=i."stayId"
          JOIN "StayMember" admin ON admin."stayId"=s.id AND admin."isAdmin"
          JOIN "StayMember" m ON m."stayId"=s.id AND m.id=i."memberId"
          WHERE i.hash=$1 AND i.expires>now() AND m."accountId" IS NULL`,
            [hash(b.code)],
          ),
        );
        check(details);
        return reply(details);
      }
      const fresh = async (q: Query) => {
        const [active] = await q(
          'SELECT "accountId" FROM "Session" WHERE hash=$1 AND expires>now() FOR UPDATE',
          [sid],
        );
        check(active, 401);
        const [recent] = await q(
          'SELECT 1 FROM "Challenge" WHERE hash=$1 AND expires>now()',
          [scopedHash("recent:" + sid)],
        );
        check(recent);
        return active.accountId as string;
      };
      const session = token();
      const createSession = async (q: Query, account: string) => {
        await q('DELETE FROM "Session" WHERE hash=$1', [sid]);
        const next = scopedHash(session);
        await q(
          `INSERT INTO "Session" VALUES ($1,$2,now()+interval '30 days')`,
          [next, account],
        );
        await q(
          `INSERT INTO "Challenge" VALUES ($1,'recent',false,now()+interval '5 minutes')`,
          [scopedHash("recent:" + next)],
        );
      };
      const allowChallenge = async (q: Query) => {
        const ip = hash(req.headers.get("x-vercel-forwarded-for") || "local");
        const [rate] = await q(
          `INSERT INTO "Throttle" VALUES ($1,1,now()+interval '5 minutes') ON CONFLICT(hash) DO UPDATE SET hits=CASE WHEN "Throttle".expires<now() THEN 1 ELSE "Throttle".hits+1 END,expires=greatest("Throttle".expires, CASE WHEN "Throttle".expires<now() THEN excluded.expires ELSE "Throttle".expires END) RETURNING hits`,
          [ip],
        );
        if (rate.hits > 30) return false;
        for (const t of ["Session", "Challenge", "Throttle", "Invite"])
          await q('DELETE FROM "' + t + '" WHERE expires<now()');
        return true;
      };
      if (b.action === "googleStart") {
        check(google);
        const state = token(),
          verifier = token();
        const ok = await tx(async (q) => {
          if (!(await allowChallenge(q))) return false;
          if (b.intent === "link") await fresh(q);
          await q(
            `INSERT INTO "Challenge" VALUES ($1,$2,false,now()+interval '5 minutes')`,
            [
              scopedHash("oauth:" + state + ":" + verifier),
              b.intent === "link" ? "link:" + sid : b.intent,
            ],
          );
          return true;
        });
        check(ok, 429);
        cookie("oauth", verifier, 300);
        return reply({ url: authorize(google, origin, state, verifier) });
      }
      if (b.action === "googleFinish") {
        check(google);
        const verifier = get("oauth");
        check(verifier);
        const [attempt] = await tx((q) =>
          q(
            'DELETE FROM "Challenge" WHERE hash=$1 AND expires>now() RETURNING challenge',
            [scopedHash("oauth:" + b.state + ":" + verifier)],
          ),
        );
        check(attempt);
        cookie("oauth", "", 0);
        const subject = await googleSubject(
          google,
          origin,
          b.code,
          verifier,
        ).catch(() => null);
        check(subject);
        const linked = attempt.challenge === "link:" + sid;
        await tx(async (q) => {
          if (linked) {
            const account = await fresh(q);
            const updated = await q(
              `UPDATE "Account" SET subject=$1 WHERE id=$2 AND (subject NOT LIKE 'google:%' OR subject=$1) RETURNING id`,
              [subject, account],
            );
            check(updated.length, 409);
            return;
          }
          check(["login", "signup"].includes(attempt.challenge));
          const [user] = await q('SELECT id FROM "Account" WHERE subject=$1', [
            subject,
          ]);
          if (user) await createSession(q, user.id);
          else {
            check(attempt.challenge === "signup", 404);
            const [created] = await q(
              'INSERT INTO "Account"(subject) VALUES ($1) RETURNING id',
              [subject],
            );
            await createSession(q, created.id);
          }
        });
        if (!linked) cookie("sid", session, 2592000);
        return reply({ linked });
      }
      if (b.action === "begin" || b.action === "beginBackup") {
        const backup = b.action === "beginBackup";
        const signup = backup || b.signup;
        const excludeCredentials = backup
          ? await tx(async (q) => {
              const account = await fresh(q);
              const keys = await q(
                'SELECT id FROM "Passkey" WHERE "accountId"=$1',
                [account],
              );
              return keys.map(({ id }) => ({ id }));
            })
          : undefined;
        const options = signup
          ? await generateRegistrationOptions({
              rpID,
              rpName: appName,
              excludeCredentials,
              userName: appName + " " + token().slice(0, 6),
              authenticatorSelection: {
                residentKey: "required",
                userVerification: "required",
              },
            })
          : await generateAuthenticationOptions({
              rpID,
              userVerification: "required",
            });
        const key = token();
        const ok = await tx(async (q) => {
          if (!(await allowChallenge(q))) return false;
          await q(
            `INSERT INTO "Challenge" VALUES ($1,$2,$3,now()+interval '3 minutes')`,
            [
              scopedHash("passkey:" + key),
              backup
                ? "backup:" + sid + ":" + options.challenge
                : options.challenge,
              signup,
            ],
          );
          return true;
        });
        check(ok, 429);
        cookie("challenge", key, 180);
        return reply(options);
      }
      if (b.action === "finish") {
        const [item] = await tx((q) =>
          q(
            'DELETE FROM "Challenge" WHERE hash=$1 AND expires>now() RETURNING *',
            [scopedHash("passkey:" + get("challenge"))],
          ),
        );
        check(item);
        cookie("challenge", "", 0);
        const backup = item.challenge.startsWith("backup:");
        if (backup) check(item.challenge.startsWith("backup:" + sid + ":"));
        const params = {
          expectedChallenge: backup
            ? item.challenge.split(":")[2]
            : item.challenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          requireUserVerification: true,
        };
        await tx(async (q) => {
          let account;
          if (item.signup) {
            const result = await verifyRegistrationResponse({
              ...params,
              response: b.response as any,
            }).catch(() => null);
            check(result?.verified && result.registrationInfo);
            const cred = result.registrationInfo.credential;
            if (backup) account = await fresh(q);
            else {
              const [row] = await q(
                'INSERT INTO "Account"(subject) VALUES ($1) RETURNING id',
                [token()],
              );
              account = row.id;
            }
            await q('INSERT INTO "Passkey" VALUES ($1,$2,$3,$4)', [
              cred.id,
              account,
              Buffer.from(cred.publicKey),
              cred.counter,
            ]);
          } else {
            const [cred] = await q(
              'SELECT * FROM "Passkey" WHERE id=$1 FOR UPDATE',
              [b.response.id],
            );
            check(cred);
            const result = await verifyAuthenticationResponse({
              ...params,
              response: b.response as any,
              credential: {
                id: cred.id,
                publicKey: new Uint8Array(cred.key),
                counter: Number(cred.counter),
              },
            }).catch(() => null);
            check(result?.verified);
            account = cred.accountId;
            await q('UPDATE "Passkey" SET counter=$2 WHERE id=$1', [
              cred.id,
              result.authenticationInfo.newCounter,
            ]);
          }
          await createSession(q, account);
        });
        cookie("sid", session, 2592000);
        return reply({});
      }
      if (b.action === "logout") {
        await tx((q) => q('DELETE FROM "Session" WHERE hash=$1', [sid]));
        cookie("sid", "", 0);
        return reply({});
      }
      check(get("sid"), 401);
      return reply(
        await tx(async (q) => {
          const [session] = await q(
            `SELECT "accountId", expires < now()+interval '7 days' AS renew FROM "Session" WHERE hash=$1 AND expires>now()`,
            [sid],
          );
          check(session, 401);
          if (session.renew) {
            await q(
              `UPDATE "Session" SET expires=now()+interval '30 days' WHERE hash=$1 AND expires>now()`,
              [sid],
            );
            cookie("sid", get("sid"), 2592000);
          }
          const account = session.accountId;
          if (b.action === "list")
            return await q(
              'SELECT s.id,s.name,s.locality,m."isAdmin",m.id AS me FROM "Stay" s JOIN "StayMember" m ON m."stayId"=s.id WHERE m."accountId"=$1 ORDER BY s.name',
              [account],
            );
          if (b.action === "create") {
            const [s] = await q(
              'INSERT INTO "Stay"(name,locality) VALUES ($1,$2) RETURNING id',
              [b.name, b.locality],
            );
            await addPerson(q, s.id, b.person, b.date, "OWNER", account);
            return s;
          }
          if (b.action === "join") {
            const [i] = await q(
              'DELETE FROM "Invite" WHERE hash=$1 AND expires>now() RETURNING *',
              [hash(b.code)],
            );
            check(i);
            const already = await q(
              'SELECT 1 FROM "StayMember" WHERE "stayId"=$1 AND "accountId"=$2',
              [i.stayId, account],
            );
            check(!already.length, 409);
            const rows = await q(
              'UPDATE "StayMember" SET "accountId"=$1 WHERE "stayId"=$2 AND id=$3 AND "accountId" IS NULL RETURNING "stayId" AS id',
              [account, i.stayId, i.memberId],
            );
            check(rows.length);
            return rows[0];
          }
          const [me] = await q(
            'SELECT id,"isAdmin" FROM "StayMember" WHERE "stayId"=$1 AND "accountId"=$2',
            [b.stay, account],
          );
          check(me);
          if (b.action === "add" || b.action === "invite") {
            check(me.isAdmin);
            const member =
              b.action === "add"
                ? await addPerson(q, b.stay, b.person, b.date, b.role, null)
                : b.member;
            return invite(q, b.stay, member);
          }
          const values = [b.stay, b.month];
          if (b.action === "read") {
            const [ledger] = await q(
              'SELECT revision,status FROM "StayMonth" WHERE "stayId"=$1 AND month=$2',
              values,
            );
            const members = await q(
              `SELECT m.id,m."displayName" AS name,m."accountId" IS NOT NULL AS linked,p.responsibility AS role,p."startsOn"::text AS start,p."endsOn"::text AS end,
 (SELECT string_agg(extract(day from d.day)::int::text || left(d.presence::text,1),',') FROM "AvailabilityDay" d WHERE d."stayId"=m."stayId" AND d."memberId"=m.id AND d.day>=$2::date AND d.day<$2::date+interval '1 month') AS dates
 FROM "StayMember" m JOIN "MembershipPeriod" p ON p."stayId"=m."stayId" AND p."memberId"=m.id WHERE m."stayId"=$1 ORDER BY m."isAdmin" DESC,m."displayName"`,
              values,
            );
            for (const person of members) {
              if (person.id === me.id) continue;
              const dates: string[] = person.dates?.split(",") ?? [];
              person.home = dates.filter((d) => d.endsWith("H")).length;
              person.away = dates.length - person.home;
              delete person.dates;
            }
            return {
              revision: ledger?.revision ?? 0,
              locked: ledger?.status === "FINALIZED",
              members,
              expenses: ledger ? await readExpenses(q, values) : [],
              transfers:
                ledger?.status === "FINALIZED"
                  ? await readTransfers(q, values)
                  : [],
            };
          }
          if (b.action !== "save")
            return mutate(q, b, { id: me.id, isAdmin: me.isAdmin }, check);
          const n = new Date(
            Date.parse(b.month.replace(/01$/, "28")) + 4 * 86400000,
          );
          n.setUTCDate(0);
          check(b.days.length === n.getUTCDate(), 400);
          const updated = await q(
            `INSERT INTO "StayMonth" ("stayId",month,revision)
              SELECT $1::uuid,$2::date,1 WHERE $3::int=0
                OR EXISTS (SELECT 1 FROM "StayMonth" WHERE "stayId"=$1 AND month=$2)
              ON CONFLICT ("stayId",month) DO UPDATE
              SET revision="StayMonth".revision+1
              WHERE "StayMonth".revision=$3 AND "StayMonth".status='OPEN'
              RETURNING revision`,
            [...values, b.revision],
          );
          check(updated.length, 409);
          // One round trip to validate membership, clear unknown days and
          // upsert confirmed days. Any mismatch rolls the whole transaction back.
          const [result] = await q(
            `WITH calendar AS (
               SELECT $2::date+i AS day, substr($4::text,i+1,1) AS mark, p."startsOn" AS start
               FROM generate_series(0,length($4::text)-1) i
               LEFT JOIN "MembershipPeriod" p ON p."stayId"=$1 AND p."memberId"=$3
                 AND $2::date+i BETWEEN p."startsOn" AND coalesce(p."endsOn",'infinity'::date)
             ), cleared AS (
               DELETE FROM "AvailabilityDay" d USING calendar c
               WHERE d."stayId"=$1 AND d."memberId"=$3 AND d.day=c.day AND c.mark='?'
             ), saved AS (
               INSERT INTO "AvailabilityDay" ("stayId","memberId","periodStart",day,presence)
               SELECT $1,$3,start,day,(CASE mark WHEN 'H' THEN 'HOME' ELSE 'AWAY' END)::"Presence"
               FROM calendar WHERE start IS NOT NULL AND mark IN ('H','A')
               ON CONFLICT ("stayId","memberId",day) DO UPDATE SET
                 presence=excluded.presence,"periodStart"=excluded."periodStart","confirmedAt"=now()
             )
             SELECT count(*)::int AS total, bool_or(start IS NOT NULL) AS eligible,
                    bool_and((mark='-')=(start IS NULL)) AS valid FROM calendar`,
            [...values, me.id, b.days],
          );
          check(
            result.eligible && result.valid && result.total === b.days.length,
            400,
          );
          return updated[0];
        }),
      );
    } catch (e) {
      const status =
        e instanceof Problem
          ? e.status
          : e instanceof SyntaxError
            ? 400
            : (e as any)?.code === "23505"
              ? 409
              : 500;
      if (status === 500) {
        const code = (e as { code?: unknown })?.code;
        console.error(
          "Request failed",
          operation,
          typeof code === "string" && /^[A-Z0-9_]{4,24}$/.test(code)
            ? code
            : "unknown",
        );
      }
      return reply({ error: status }, status);
    }
  };
}
