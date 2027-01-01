import { reconcileAlerts } from "./alerts.ts";
import { isBill, billAction } from "./bills.ts";
import { staffAction, isStaffAction } from "./staff.ts";
import { contacts } from "./contacts.ts";
import { getBudgets, setBudget } from "./budgets.ts";
import { indiaToday, lastDay, staffKind } from "../domain/ledger.ts";

import { profilePhoto, encode } from "./profile-photo.ts";
import { BodyTooLargeError, readBodyText, clientIpHash } from "./http.ts";
import {
  readTransfers,
  outstandingMonths,
  windowState,
  rebuild,
  applyCredit,
} from "./settlements.ts";
import { mutate, readExpenses } from "./ledger.ts";
import { authorize, googleSubject, type Google } from "./google.ts";
import { createHash, randomBytes } from "node:crypto";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { nestRequest } from "../contracts/nest.ts";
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
    `INSERT INTO "Invite" SELECT $1,"stayId",id,now()+interval '48 hours' FROM "StayMember" WHERE "stayId"=$2 AND id=$3 AND "accountId" IS NULL AND EXISTS (SELECT 1 FROM "MembershipPeriod" WHERE "stayId"=$2 AND "memberId"=$3 AND "endsOn" IS NULL) ON CONFLICT ("stayId","memberId") DO UPDATE SET hash=excluded.hash,expires=excluded.expires RETURNING hash`,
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
      const raw = await readBodyText(req, 32768);
      const parsed = nestRequest.safeParse(JSON.parse(raw));
      check(parsed.success, 400);
      const b = parsed.data;
      operation = b.action;
      const sid = scopedHash(get("sid"));
      const allowRate = async (
        q: Query,
        bucket: string,
        limit: number,
        seconds = 60,
      ) => {
        const key = scopedHash(bucket + ":" + clientIpHash(req));
        const [rate] = await q(
          `INSERT INTO "Throttle" VALUES ($1,1,now()+make_interval(secs=>$2))
           ON CONFLICT(hash) DO UPDATE SET
             hits=CASE WHEN "Throttle".expires<now() THEN 1 ELSE "Throttle".hits+1 END,
             expires=CASE WHEN "Throttle".expires<now() THEN excluded.expires ELSE "Throttle".expires END
           RETURNING hits`,
          [key, seconds],
        );
        return rate.hits <= limit;
      };
      if (b.action === "authOptions") {
        if (!get("sid")) return reply({ google: !!google, legacy: false });
        const legacy = await tx(async (q) => {
          if (!(await allowRate(q, "authOptions", 120))) return null;
          return q(
            `SELECT 1 FROM "Session" s JOIN "Account" a ON a.id=s."accountId" WHERE s.hash=$1 AND s.expires>now() AND a.subject NOT LIKE 'google:%'`,
            [sid],
          );
        });
        check(legacy, 429);
        return reply({ google: !!google, legacy: legacy.length > 0 });
      }
      if (b.action === "preview") {
        const details = await tx(async (q) => {
          if (!(await allowRate(q, "preview", 60))) return "limited" as const;
          const [row] = await q(
            `SELECT s.name AS stay, admin."displayName" AS inviter, m."displayName" AS person
          FROM "Invite" i JOIN "Stay" s ON s.id=i."stayId"
          JOIN "StayMember" admin ON admin."stayId"=s.id AND admin."isAdmin"
          JOIN "StayMember" m ON m."stayId"=s.id AND m.id=i."memberId"
          WHERE i.hash=$1 AND i.expires>now() AND m."accountId" IS NULL`,
            [hash(b.code)],
          );
          return row ?? null;
        });
        check(details !== "limited", 429);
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
          [scopedHash("google-recent:" + sid)],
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
          [scopedHash("google-recent:" + next)],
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

          await q(
            `INSERT INTO "Challenge" VALUES ($1,$2,false,now()+interval '5 minutes')`,
            [scopedHash("oauth:" + state + ":" + verifier), b.intent],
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
        check(["login", "signup", "continue"].includes(attempt.challenge));
        await tx(async (q) => {
          const [user] = await q(
            `INSERT INTO "Account"(subject) VALUES ($1)
            ON CONFLICT (subject) DO UPDATE SET subject=excluded.subject RETURNING id`,
            [subject],
          );
          await createSession(q, user.id);
        });
        cookie("sid", session, 2592000);
        return reply({ linked: false });
      }
      // Only an already authenticated Google user may prove ownership of a legacy Nest.
      // This challenge cannot start a session on its own.
      if (b.action === "restoreStart") {
        const options = await generateAuthenticationOptions({
          rpID,
          userVerification: "required",
        });
        const key = token();
        const ok = await tx(async (q) => {
          await fresh(q);
          if (!(await allowChallenge(q))) return false;
          await q(
            `INSERT INTO "Challenge" VALUES ($1,$2,false,now()+interval '3 minutes')`,
            [scopedHash("restore:" + sid + ":" + key), options.challenge],
          );
          return true;
        });
        check(ok, 429);
        cookie("restore", key, 180);
        return reply(options);
      }
      if (b.action === "restoreFinish") {
        const [attempt] = await tx((q) =>
          q(
            'DELETE FROM "Challenge" WHERE hash=$1 AND expires>now() RETURNING challenge',
            [scopedHash("restore:" + sid + ":" + get("restore"))],
          ),
        );
        check(attempt);
        cookie("restore", "", 0);
        await tx(async (q) => {
          const account = await fresh(q);
          const [cred] = await q(
            `SELECT p.* FROM "Passkey" p JOIN "Account" a ON a.id=p."accountId"
             WHERE p.id=$1 AND a.subject NOT LIKE 'google:%' AND a.subject NOT LIKE 'retired:%' FOR UPDATE`,
            [b.response.id],
          );
          check(cred);
          const result = await verifyAuthenticationResponse({
            expectedChallenge: attempt.challenge,
            expectedOrigin: origin,
            expectedRPID: rpID,
            requireUserVerification: true,
            response: b.response as unknown as Parameters<
              typeof verifyAuthenticationResponse
            >[0]["response"],
            credential: {
              id: cred.id,
              publicKey: new Uint8Array(cred.key),
              counter: Number(cred.counter),
            },
          }).catch(() => null);
          check(result?.verified);
          const [googleAccount] = await q(
            `SELECT subject FROM "Account" WHERE id=$1 AND subject LIKE 'google:%' FOR UPDATE`,
            [account],
          );
          check(googleAccount);
          const existing = await q(
            'SELECT 1 FROM "StayMember" WHERE "accountId"=$1',
            [account],
          );
          check(!existing.length, 409);
          const previous = await q(
            'SELECT 1 FROM "StayMember" WHERE "accountId"=$1',
            [cred.accountId],
          );
          check(previous.length);
          // Preserve the original account ID and every related ledger and membership.
          await q(
            "SELECT set_config('hn.actor',$1,true),set_config('hn.action','Account restored',true)",
            [cred.accountId],
          );
          await q('UPDATE "Passkey" SET counter=$2 WHERE id=$1', [
            cred.id,
            result.authenticationInfo.newCounter,
          ]);
          await q('UPDATE "Account" SET subject=$1 WHERE id=$2', [
            "retired:" + token(),
            account,
          ]);
          await q('UPDATE "Account" SET subject=$1 WHERE id=$2', [
            googleAccount.subject,
            cred.accountId,
          ]);
          await q('DELETE FROM "Session" WHERE "accountId" IN ($1,$2)', [
            account,
            cred.accountId,
          ]);
          await createSession(q, cred.accountId);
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
      // Keep sharp image decoding outside DB connections and row locks.
      let preparedPhoto: Buffer | null | undefined;
      if (b.action === "setProfilePhoto") {
        const [active] = await tx((q) =>
          q('SELECT "accountId" FROM "Session" WHERE hash=$1 AND expires>now()', [
            sid,
          ]),
        );
        check(active, 401);
        if (b.photo === null) {
          preparedPhoto = null;
        } else {
          const encoded = await encode(b.photo);
          check(encoded, 400);
          preparedPhoto = encoded;
        }
      } else if (
        (b.action === "staffAdd" || b.action === "staffEdit") &&
        b.photo
      ) {
        const [auth] = await tx((q) =>
          q(
            `SELECT coalesce(m."isAdmin" AND p."memberId" IS NOT NULL, false) AS "isAdmin" FROM "Session" s
             LEFT JOIN "StayMember" m ON m."stayId"=$2 AND m."accountId"=s."accountId"
             LEFT JOIN "MembershipPeriod" p ON m."stayId"=p."stayId" AND p."memberId"=m.id
               AND p.responsibility='MEMBER'
               AND $3::date BETWEEN p."startsOn" AND coalesce(p."endsOn",'infinity'::date)
             WHERE s.hash=$1 AND s.expires>now()
             ORDER BY p."startsOn" DESC NULLS LAST LIMIT 1`,
            [sid, b.stay, indiaToday()],
          ),
        );
        check(auth, 401);
        check(auth.isAdmin);
        const encoded = await encode(b.photo);
        check(encoded, 400);
        preparedPhoto = encoded;
      }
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
          if (
            ![
              "list",
              "history",
              "getBudgets",
              "read",
              "listMerchants",
              "contactStatus",
              "getContact",
              "getProfilePhoto",
              "getAlertCount",
            ].includes(b.action)
          )
            await q("SELECT set_config('hn.source','HissaNest',true)");
          if (
            b.action === "getProfilePhoto" ||
            b.action === "setProfilePhoto"
          ) {
            if (b.action === "setProfilePhoto")
              await q(
                "SELECT set_config('hn.actor',$1,true),set_config('hn.action','Profile photo changed',true)",
                [account],
              );
            const result = await profilePhoto(q, account, b, preparedPhoto);
            check(result, 400);
            return result;
          }
          if (
            b.action === "contactStatus" ||
            b.action === "getContact" ||
            b.action === "saveContact" ||
            b.action === "deleteContact"
          ) {
            const result = await contacts(q, account, b);
            check(result !== undefined);
            return result;
          }
          if (isBill(b)) return billAction(q, account, b, check);
          if (isStaffAction(b)) {
            const result = await staffAction(
              q,
              account,
              b,
              check,
              undefined,
              preparedPhoto,
            );
            if (
              [
                "staffAdd",
                "staffEdit",
                "staffRevise",
                "staffArchive",
                "staffLink",
                "staffPay",
              ].includes(b.action)
            )
              await reconcileAlerts(q, b.stay);
            return result;
          }
          return nestAction(q, account, b);
        }),
      );
    } catch (e) {
      const status =
        e instanceof Problem
          ? e.status
          : e instanceof BodyTooLargeError
            ? 413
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

export async function hasOutstandingBalance(
  q: Query,
  stay: string,
  member: string,
) {
  const pending = await q(
    `SELECT 1 FROM "SettlementBalance" WHERE "stayId"=$1
      AND ("debtorId"=$2 OR "creditorId"=$2) AND pending>0
      UNION ALL SELECT 1 FROM "Settlement" WHERE "stayId"=$1
      AND ("debtorId"=$2 OR "creditorId"=$2) AND remaining>0
      LIMIT 1`,
    [stay, member],
  );
  return pending.length > 0;
}

export async function nestAction(
  q: Query,
  account: string,
  b: Extract<
    import("../contracts/nest.ts").NestRequest,
    {
      action:
        | "list"
        | "read"
        | "add"
        | "removeMember"
        | "setSettlementDay"
        | "setSettlementView"
        | "transferAdmin"
        | "changeRole"
        | "history"
        | "getBudgets"
        | "setBudget"
        | "undoPayment"
        | "invite"
        | "join"
        | "create"
        | "save"
        | "listMerchants"
        | "setExpenseMerchant"
        | "expense"
        | "settle"
        | "recordPayment"
        | "openSettlements"
        | "removeExpense";
    }
  >,
  expenseTarget?: { id: string; edit: boolean },
  nestHistoryOnly = false,
) {
  if (b.action === "listMerchants")
    return {
      version: 1,
      merchants: await q(
        'SELECT id,name,aliases,"iconKey","suggestedKind" FROM "Merchant" WHERE active ORDER BY "sortOrder",id',
      ),
    };
  if (b.action === "list")
    return await q(
      'SELECT s.id,s.name,s.locality,m."isAdmin",m.id AS me FROM "Stay" s JOIN "StayMember" m ON m."stayId"=s.id WHERE m."accountId"=$1 ORDER BY s.name',
      [account],
    );
  if (b.action === "expense" && b.editId)
    expenseTarget = { id: b.editId, edit: true };
  if (!["read", "history", "getBudgets"].includes(b.action)) {
    await q(
      "SELECT set_config('hn.actor',$1,true),set_config('hn.action',$2,true)",
      [
        account,
        b.action === "expense" && expenseTarget?.edit
          ? "editExpense"
          : b.action,
      ],
    );
  }
  if (b.action === "create") {
    const [s] = await q(
      'INSERT INTO "Stay"(name,locality) VALUES ($1,$2) RETURNING id',
      [b.name, b.locality],
    );
    await addPerson(q, s.id, b.person, b.date, "MEMBER", account);
    return s;
  }
  if (b.action === "join") {
    await q('SELECT id FROM "Account" WHERE id=$1 FOR UPDATE', [account]);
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
  // Serialize privileged actions with handoffs before checking authority.
  if (
    [
      "setBudget",
      "removeMember",
      "removeExpense",
      "setExpenseMerchant",
      "save",
      "recordPayment",
      "settle",
      "setSettlementDay",
      "setSettlementView",
      "transferAdmin",
      "changeRole",
      "undoPayment",
      "expense",
      "add",
      "invite",
      "openSettlements",
    ].includes(b.action)
  )
    await q('SELECT id FROM "Stay" WHERE id=$1 FOR UPDATE', [b.stay]);
  if (["read", "history", "getBudgets"].includes(b.action))
    await q('SELECT id FROM "Stay" WHERE id=$1 FOR SHARE', [b.stay]);
  const [me] = await q(
    `SELECT m.id,m."isAdmin",p.responsibility FROM "StayMember" m
    JOIN "MembershipPeriod" p ON p."stayId"=m."stayId" AND p."memberId"=m.id
    WHERE m."stayId"=$1 AND m."accountId"=$2 ORDER BY p."startsOn" DESC LIMIT 1`,
    [b.stay, account],
  );
  check(me);
  const guest = me.responsibility === "GUEST";
  if (b.action === "getBudgets" || b.action === "setBudget") {
    if (b.action === "setBudget") {
      check(b.scope === "Personal" || (!guest && me.isAdmin));
      const [locked] = await q(
        `SELECT 1 FROM "StayMonth" WHERE "stayId"=$1 AND month=$2 AND status='FINALIZED'`,
        [b.stay, b.month],
      );
      check(!locked, 409);
      check(
        !b.recurring || b.month.slice(0, 7) >= indiaToday().slice(0, 7),
        400,
      );
      await setBudget(
        q,
        b.stay,
        b.scope === "Personal" ? me.id : null,
        b.month,
        b.recurring,
        b.limitPaise,
      );
    }
    return getBudgets(q, b.stay, b.month, me.id, guest);
  }
  if (b.action === "history")
    return q(
      `SELECT e.id::text,to_char(e.happened AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at,
   coalesce(m."displayName",CASE WHEN e.actor=$2 THEN 'You' ELSE 'System' END) AS actor,
   e.source,e.operation,e.entity,e.before_data AS before,e.after_data AS after
   FROM audit_event e LEFT JOIN "StayMember" m ON m."accountId"=e.actor AND m."stayId"=$1
   WHERE (NOT $6::boolean OR (e.stay=$1 AND e.entity NOT IN ('EmergencyContact','NestStaff','StaffPayment','StaffAttendance','StaffSalary','RecurringBill','BillOccurrence','BillPayment','NestAlert'))) AND ($3::bigint IS NULL OR e.id<$3) AND (e.entity<>'Budget' OR
      (coalesce(e.after_data,e.before_data)->>'memberId' IS NULL AND NOT $4::boolean) OR
      (e.actor=$2 AND coalesce(e.after_data,e.before_data)->>'memberId'=$5))
   AND ((e.stay IS NULL AND e.actor=$2) OR
   (e.stay=$1 AND (
    (NOT $4::boolean AND (e.actor=$2 OR (e.entity NOT IN ('AvailabilityDay','Invite') AND e.operation<>'save')))
    OR (e.actor=$2 AND $4::boolean AND (e.entity IN ('AvailabilityDay','Expense','ExpenseShare','Budget')
      OR (e.entity='Settlement' AND coalesce(e.after_data,e.before_data)->>'debtorId'=$5)
      OR (e.entity='StayMember' AND coalesce(e.after_data,e.before_data)->>'id'=$5))))))
   ORDER BY e.id DESC LIMIT 40`,
      [b.stay, account, b.before ?? null, guest, me.id, nestHistoryOnly],
    );
  if (guest)
    check(
      [
        "expense",
        "removeExpense",
        "setExpenseMerchant",
        "read",
        "save",
        "recordPayment",
        "settle",
        "undoPayment",
      ].includes(b.action),
    );
  if (b.action === "removeMember") {
    check(me.isAdmin && b.member !== me.id);
    const args = [b.stay, b.member];
    const [target] = await q(
      `SELECT m."accountId" AS account FROM "StayMember" m
      JOIN "MembershipPeriod" p ON p."stayId"=m."stayId" AND p."memberId"=m.id
      WHERE m."stayId"=$1 AND m.id=$2 AND NOT m."isAdmin" AND p."endsOn" IS NULL
      FOR UPDATE OF m,p`,
      args,
    );
    check(target, 409);
    // Months settle independently. Never net opposite balances across periods.
    check(!(await hasOutstandingBalance(q, b.stay, b.member)), 422);
    await q(
      'DELETE FROM "EmergencyContact" WHERE "stayId"=$1 AND "memberId"=$2',
      args,
    );
    // Retain historical foreign keys. Ended, unlinked people are archived.
    await q('DELETE FROM "Invite" WHERE "stayId"=$1 AND "memberId"=$2', args);
    await q(
      'UPDATE "MembershipPeriod" SET "endsOn"=greatest("startsOn",$3::date) WHERE "stayId"=$1 AND "memberId"=$2 AND "endsOn" IS NULL',
      [...args, indiaToday()],
    );
    await q(
      'UPDATE "StayMember" SET "accountId"=NULL WHERE "stayId"=$1 AND id=$2',
      args,
    );
    if (target.account) {
      const [schema] = await q(
        "SELECT to_regclass('hissanest.mcp_grant') IS NOT NULL AS enabled",
      );
      if (schema.enabled)
        await q(
          "UPDATE mcp_grant SET stays=array_remove(stays,$1::uuid) WHERE account=$2 AND $1::uuid=ANY(stays)",
          [b.stay, target.account],
        );
    }
    return {};
  }
  if (b.action === "changeRole") {
    check(me.isAdmin && b.member !== me.id);
    const rows = await q(
      `UPDATE "MembershipPeriod" p SET responsibility=$3 FROM "StayMember" m
      WHERE p."stayId"=$1 AND p."memberId"=$2 AND p."endsOn" IS NULL AND p.responsibility<>$3
      AND m.id=p."memberId" AND m."stayId"=p."stayId" AND NOT m."isAdmin" RETURNING p."memberId"`,
      [b.stay, b.member, b.role],
    );
    check(rows.length === 1, 409);
    return {};
  }
  if (b.action === "undoPayment") {
    const changed = await q(
      `UPDATE "StayMonth" SET revision=revision+1 WHERE "stayId"=$1 AND month=$2 AND revision=$3 RETURNING revision`,
      [b.stay, b.month, b.revision],
    );
    check(changed.length, 409);
    const removed = await q(
      `DELETE FROM "Settlement" WHERE "stayId"=$1 AND month=$2 AND "debtorId"=$3 AND id=$4 AND origin IS NULL AND surplus=remaining AND EXISTS (SELECT 1 FROM "StayMember" m WHERE m."stayId"=$1 AND m.id="Settlement"."creditorId" AND m."accountId" IS NOT NULL) RETURNING id`,
      [b.stay, b.month, me.id, b.payment],
    );
    check(removed.length === 1, 409);
    await rebuild(q, b.stay, b.month);
    await applyCredit(q, b.stay);
    await q(
      'UPDATE "Statement" SET "settledAt"=NULL WHERE "stayId"=$1 AND month=$2 AND "memberId"=$3',
      [b.stay, b.month, me.id],
    );
    return {};
  }
  if (b.action === "setSettlementDay") {
    check(me.isAdmin && !guest);
    const today = indiaToday(),
      month = today.slice(0, 7) + "-01";
    const state = await windowState(q, b.stay, month);
    // Remember today's open window even in a Nest with no ledger yet.
    if (state.settlementOpen && !state.locked)
      await q(
        `INSERT INTO "StayMonth" ("stayId",month,"openedOn") VALUES($1,$2,$3)
      ON CONFLICT ("stayId",month) DO UPDATE SET "openedOn"=excluded."openedOn"`,
        [b.stay, month, state.opensOn],
      );
    await q('UPDATE "Stay" SET "settlementDay"=$2 WHERE id=$1', [
      b.stay,
      b.day,
    ]);
    return {};
  }
  if (b.action === "setSettlementView") {
    check(me.isAdmin && !guest);
    const changed = await q(
      'UPDATE "Stay" SET "showDirectBalances"=$2 WHERE id=$1 AND "showDirectBalances"<>$2 RETURNING id',
      [b.stay, b.showDirectBalances],
    );
    if (changed.length) {
      const months = await q(
        `UPDATE "StayMonth" SET revision=revision+1 WHERE "stayId"=$1 AND status='OPEN' AND "directMethod" IS NULL RETURNING month::text AS period`,
        [b.stay],
      );
      for (const row of months) await rebuild(q, b.stay, row.period);
      await applyCredit(q, b.stay);
    }
    return {};
  }
  if (b.action === "transferAdmin") {
    check(me.isAdmin && b.member !== me.id);
    const [target] = await q(
      `SELECT m.id FROM "StayMember" m
      JOIN "MembershipPeriod" p ON p."stayId"=m."stayId" AND p."memberId"=m.id
      WHERE m."stayId"=$1 AND m.id=$2 AND m."accountId" IS NOT NULL
      AND p.responsibility <> 'GUEST' AND $3::date BETWEEN p."startsOn" AND coalesce(p."endsOn",'infinity'::date) FOR UPDATE OF m`,
      [b.stay, b.member, indiaToday()],
    );
    check(target);
    await q(
      'UPDATE "StayMember" SET "isAdmin"=false WHERE "stayId"=$1 AND id=$2',
      [b.stay, me.id],
    );
    const promoted = await q(
      'UPDATE "StayMember" SET "isAdmin"=true WHERE "stayId"=$1 AND id=$2 RETURNING id',
      [b.stay, target.id],
    );
    check(promoted.length === 1, 409);
    return {};
  }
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
    const ledger = await windowState(q, b.stay, b.month);
    const members = await q(
      `SELECT m.id,m."displayName" AS name,m."accountId" IS NOT NULL AS linked,CASE WHEN m."isAdmin" THEN 'ADMIN' ELSE p.responsibility::text END AS role,p."startsOn"::text AS start,p."endsOn"::text AS end,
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
    const active = members.filter((m) => m.linked || !m.end);
    const view = {
      ...ledger,
      members: active,
      expenses: await readExpenses(q, values),
      outstandingMonths: (await outstandingMonths(q, b.stay, me.id))
        .filter((row) => row.owedPaise > 0)
        .map((row) => row.month),
      credits: await q(
        'SELECT "debtorId" AS "from","creditorId" AS "to",month::text AS origin,remaining::float8 AS amount FROM "Settlement" WHERE "stayId"=$1 AND month<$2 AND remaining>0',
        values,
      ),
      transfers: await readTransfers(q, values, me.id),
    };
    if (!guest)
      return {
        ...view,
        relatedNames: Object.fromEntries(
          members.filter((m) => !m.linked && m.end).map((m) => [m.id, m.name]),
        ),
      };
    // Net the complete ledger first. Hidden bills can change the counterparty.
    const involved = (t: Record<string, any>) =>
      t.from === me.id || t.to === me.id;
    const personalEstimate = view.locked
      ? []
      : view.transfers.filter(involved).map((t) => ({
          from: t.from,
          to: t.to,
          amount: t.amount,
          paid: t.paid,
          estimatedCredit: t.receipts.reduce((sum, r) => sum + r.amount, 0),
        }));
    const expenses = view.expenses.filter(
      (e) => e.payer === me.id || e.shares[me.id] > 0,
    );
    const visible = new Set(expenses.map((e) => e.id));
    const transfers = view.transfers.filter(involved).map((t) => ({
      ...t,
      receipts: t.receipts.map((r) => ({
        ...r,
        expenses: r.expenses.filter((id) => visible.has(id)),
      })),
    }));
    const credits = view.credits.filter(involved);
    const related = new Set(
      expenses.flatMap((e) => [e.payer, ...Object.keys(e.shares)]),
    );
    for (const t of [...transfers, ...credits, ...personalEstimate]) {
      related.add(t.from);
      related.add(t.to);
    }
    // Expose only overlapping split eligibility, never peers' calendars or account status.
    const self = members.filter((m) => m.id === me.id);
    const end = lastDay(b.month);
    const splitParticipants = active.flatMap((m) =>
      self.flatMap((period) => {
        const start = [b.month, period.start, m.start].sort().at(-1)!;
        const through = [end, period.end ?? end, m.end ?? end].sort()[0];
        return start > through
          ? []
          : [{ id: m.id, name: m.name, role: m.role, start, end: through }];
      }),
    );
    return {
      ...view,
      splitParticipants,
      expenses,
      transfers,
      credits,
      personalEstimate,
      members: self,
      relatedNames: Object.fromEntries(
        members.filter((m) => related.has(m.id)).map((m) => [m.id, m.name]),
      ),
    };
  }
  // New salaries must use staffPay. Only existing salary bills may keep their category.
  if (b.action === "expense" && staffKind(b.kind)) {
    check(expenseTarget?.edit, 400);
    const [previous] = await q(
      'SELECT kind FROM "Expense" WHERE "stayId"=$1 AND month=$2 AND id=$3',
      [b.stay, b.month, expenseTarget.id],
    );
    check(previous?.kind === b.kind, 400);
  }
  if (b.action !== "save") {
    const result = await mutate(
      q,
      b,
      { id: me.id, isAdmin: me.isAdmin },
      check,
      expenseTarget,
    );
    if (expenseTarget?.edit || b.action === "removeExpense")
      await reconcileAlerts(q, b.stay);
    return result;
  }
  const n = new Date(Date.parse(b.month.replace(/01$/, "28")) + 4 * 86400000);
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
  check(result.eligible && result.valid && result.total === b.days.length, 400);
  return updated[0];
}
