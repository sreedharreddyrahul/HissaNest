import type { NestRequest } from "../contracts/nest.ts";
import { indiaToday } from "../domain/ledger.ts";
import type { Query } from "./db.ts";

type ContactRequest = Extract<
  NestRequest,
  { action: "contactStatus" | "getContact" | "saveContact" | "deleteContact" }
>;

// Session-only. Serialize authorization with removal, role changes and handoff.
export async function contacts(q: Query, account: string, b: ContactRequest) {
  const write = b.action === "saveContact" || b.action === "deleteContact";
  await q(
    'SELECT id FROM "Stay" WHERE id=$1 FOR ' + (write ? "UPDATE" : "SHARE"),
    [b.stay],
  );
  const rows = await q(
    `
 SELECT m.id AS member,m."isAdmin",m."accountId"=$2 AS self,p.responsibility,
 c."memberId" IS NOT NULL AS saved
 FROM "StayMember" m
 JOIN "MembershipPeriod" p ON p."stayId"=m."stayId" AND p."memberId"=m.id
 LEFT JOIN "EmergencyContact" c ON c."stayId"=m."stayId" AND c."memberId"=m.id
 WHERE m."stayId"=$1 AND m."accountId" IS NOT NULL
 AND $3::date BETWEEN p."startsOn" AND coalesce(p."endsOn",'infinity'::date)`,
    [b.stay, account, indiaToday()],
  );
  const me = rows.find((r) => r.self);
  if (!me) return;
  const visible = rows.filter((r) => r.self || me.responsibility !== "GUEST");
  if (b.action === "contactStatus")
    return visible.map(({ member, saved }) => ({ member, saved }));
  if (!visible.some((r) => r.member === b.member)) return;
  const args = [b.stay, b.member];
  if (b.action === "getContact") {
    const [contact] = await q(
      'SELECT name,relationship,phone FROM "EmergencyContact" WHERE "stayId"=$1 AND "memberId"=$2',
      args,
    );
    return contact ?? null;
  }
  if (!me.isAdmin && me.member !== b.member) return;
  await q("SELECT set_config('hn.actor',$1,true)", [account]);
  if (b.action === "deleteContact") {
    await q(
      'DELETE FROM "EmergencyContact" WHERE "stayId"=$1 AND "memberId"=$2',
      args,
    );
  } else {
    const { name, relationship, phone } = b.contact;
    await q(
      `INSERT INTO "EmergencyContact" ("stayId","memberId",name,relationship,phone,"updatedBy")
 VALUES ($1,$2,$3,$4,$5,$6)
 ON CONFLICT ("stayId","memberId") DO UPDATE SET name=$3,relationship=$4,phone=$5,"updatedBy"=$6,"updatedAt"=now()`,
      [...args, name, relationship, phone, account],
    );
  }
  return {};
}
