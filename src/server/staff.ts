import { randomUUID } from "node:crypto";
import { period, statement } from "../domain/staff.ts";
import { type StaffRequest } from "../contracts/staff.ts";
import type { NestRequest } from "../contracts/nest.ts";
import { indiaToday } from "../domain/ledger.ts";
import type { Query } from "./db.ts";
import { mutate } from "./ledger.ts";
import { encode } from "./profile-photo.ts";
import { readStaff } from "./staff-data.ts";

export function isStaffAction(b: NestRequest): b is StaffRequest {
  return b.action.startsWith("staff");
}
type Check = (ok: unknown, status?: number) => asserts ok;
export async function staffAction(
  q: Query,
  account: string,
  b: StaffRequest,
  check: Check,
) {
  const today = indiaToday(),
    stay = b.stay;
  const read = b.action === "staffList" || b.action === "staffDue";
  await q(
    'SELECT id FROM "Stay" WHERE id=$1 FOR ' + (read ? "SHARE" : "UPDATE"),
    [stay],
  );
  const [me] = await q(
    `SELECT m.id,m."isAdmin" FROM "StayMember" m JOIN "MembershipPeriod" p ON m."stayId"=p."stayId" AND p."memberId"=m.id WHERE m."stayId"=$1 AND m."accountId"=$2 AND p.responsibility='MEMBER' AND $3::date BETWEEN p."startsOn" AND coalesce(p."endsOn",'infinity'::date)`,
    [stay, account, today],
  );
  check(me);
  if (b.action === "staffList")
    return readStaff(q, stay, b.month, undefined, true);
  if (b.action === "staffDue") {
    const rows = await readStaff(q, stay, b.month);
    const due = rows
      .map((s) => statement(s, b.month, today))
      .filter((s) => s.deadline <= today && s.pending > 0);
    return {
      count: due.length,
      pending: due.reduce((n, s) => n + s.pending, 0),
    };
  }
  check(me.isAdmin || b.action === "staffPay" || b.action === "staffMark");
  await q(
    "SELECT set_config('hn.actor',$1,true),set_config('hn.action',$2,true)",
    [account, b.action],
  );
  const id = b.action === "staffAdd" ? randomUUID() : b.staff;
  const key = [stay, id];
  async function salary(month: string, amount: number, adjustment = false) {
    await q(
      `INSERT INTO "StaffSalary" ("stayId",staff,month,amount,adjustment) VALUES($1,$2,$3,$4,$5)
 ON CONFLICT ("stayId",staff,month,adjustment) DO UPDATE SET amount=excluded.amount`,
      [...key, month, amount, adjustment],
    );
  }
  if (b.action === "staffAdd" || b.action === "staffEdit") {
    const photo = b.photo ? await encode(b.photo) : null;
    check(b.photo == null || photo, 400);
    if (b.action === "staffAdd") {
      check(b.start <= today, 400);
      await q(
        'INSERT INTO "NestStaff" ("stayId",id,profile,photo,start_date) VALUES ($1,$2,$3,$4,$5)',
        [...key, b.profile, photo, b.start],
      );
      await salary(period(b.start), b.amount);
      if (b.first) await salary(period(b.start), b.first, true);
    } else {
      const rows = await q(
        'UPDATE "NestStaff" SET profile=$3,photo=CASE WHEN $4 THEN $5 ELSE photo END,version=version+1 WHERE "stayId"=$1 AND id=$2 AND version=$6 AND end_date IS NULL RETURNING id',
        [...key, b.profile, b.photo !== undefined, photo, b.version],
      );
      check(rows.length, 409);
    }
    return {};
  }
  const month = "month" in b ? b.month : period("date" in b ? b.date : b.end);
  const [person] = await readStaff(q, stay, month, id);
  check(person, 404);
  if ("version" in b) check(b.version === person.version, 409);
  const bill = statement(person, month, today);
  check(bill.employed, 409);
  if (b.action === "staffMark") {
    check(
      b.date <= today &&
        b.date >= person.start &&
        (!person.end || b.date <= person.end),
      400,
    );
    if (b.status)
      await q(
        'INSERT INTO "StaffAttendance" VALUES ($1,$2,$3,$4) ON CONFLICT ("stayId",staff,day) DO UPDATE SET status=excluded.status',
        [...key, b.date, b.status],
      );
    else
      await q(
        'DELETE FROM "StaffAttendance" WHERE "stayId"=$1 AND staff=$2 AND day=$3',
        [...key, b.date],
      );
    return {};
  }
  if (b.action === "staffPay") {
    check(
      b.date >= person.start &&
        b.date >= month &&
        b.outstanding === bill.pending &&
        b.amount <= bill.pending &&
        b.participants.includes(me.id),
      409,
    );
    const single =
      person.profile.roles.length === 1 ? person.profile.roles[0] : "";
    const [kind, merchant] =
      single === "Cooking"
        ? (["COOK", "cook"] as const)
        : single === "Cleaning"
          ? (["MAID", "homehelp"] as const)
          : (["STAFF_SALARY", "staff-salary"] as const);
    const expense = randomUUID(),
      paidMonth = period(b.date);
    await mutate(
      q,
      {
        action: "expense",
        stay,
        month: paidMonth,
        revision: b.revision,
        amount: b.amount,
        date: b.date,
        participants: b.participants,
        kind,
        merchant: { id: merchant },
        title: "Staff salary · " + month.slice(0, 7),
      },
      { id: me.id, isAdmin: me.isAdmin },
      check,
      { id: expense, edit: false },
    );
    await q(
      'INSERT INTO "StaffPayment" ("stayId",staff,period,month,expense,method) VALUES ($1,$2,$3,$4,$5,$6)',
      [...key, month, paidMonth, expense, b.method],
    );
    return {};
  }
  check(!person.end, 409);
  if (b.action === "staffRevise") {
    check(month >= period(today), 400);
    const [next] = await q(
      'SELECT min(month)::text AS next FROM "StaffSalary" WHERE "stayId"=$1 AND staff=$2 AND month>$3 AND NOT adjustment',
      [...key, month],
    );
    const locked = await q(
      `SELECT 1 FROM "StayMonth" WHERE "stayId"=$1 AND month>=$2 AND month<coalesce($3::date,'infinity'::date) AND status='FINALIZED'`,
      [stay, month, next.next],
    );
    check(!locked.length, 409);
    await salary(month, b.amount);
  } else {
    check(b.end >= person.start && b.end <= today, 400);
    const later = await q(
      `SELECT 1 FROM "StaffAttendance" WHERE "stayId"=$1 AND staff=$2 AND day>$3 UNION ALL SELECT 1 FROM "StaffPayment" WHERE "stayId"=$1 AND staff=$2 AND period>$4`,
      [...key, b.end, month],
    );
    check(!later.length, 409);
    await q('UPDATE "NestStaff" SET end_date=$3 WHERE "stayId"=$1 AND id=$2', [
      ...key,
      b.end,
    ]);
    if (b.final) await salary(month, b.final, true);
  }
  const [updated] = await readStaff(q, stay, month, id);
  check(statement(updated, month).pending >= 0, 409);
  await q(
    'UPDATE "NestStaff" SET version=version+1 WHERE "stayId"=$1 AND id=$2',
    key,
  );
  return {};
}
