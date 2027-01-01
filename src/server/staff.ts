import { resident } from "./resident.ts";
import { alertCount, reconcileAlerts } from "./alerts.ts";
import { randomUUID } from "node:crypto";
import { period, statement } from "../domain/staff.ts";
import { type StaffRequest } from "../contracts/staff.ts";
import type { NestRequest } from "../contracts/nest.ts";
import { indiaToday, staffKind } from "../domain/ledger.ts";
import type { Query } from "./db.ts";
import { mutate } from "./ledger.ts";
import { encode } from "./profile-photo.ts";
import { readStaff } from "./staff-data.ts";

export function isStaffAction(b: NestRequest): b is StaffRequest {
  return (
    b.action === "listAlerts" ||
    b.action === "getAlertCount" ||
    b.action.startsWith("staff")
  );
}
type Check = (ok: unknown, status?: number) => asserts ok;
export async function staffAction(
  q: Query,
  account: string,
  b: StaffRequest,
  check: Check,
  paymentId?: string,
  encodedPhoto?: Buffer | null,
) {
  const today = indiaToday(),
    stay = b.stay;
  const read =
    b.action === "getAlertCount" ||
    b.action === "staffLinks" ||
    b.action === "staffList" ||
    b.action === "staffDue";
  let photo: Buffer | null | undefined = encodedPhoto;
  if (
    photo === undefined &&
    (b.action === "staffAdd" || b.action === "staffEdit") &&
    b.photo
  ) {
    // Check current admin status before invoking sharp, prior to locking Stay.
    const [auth] = await q(
      `SELECT m."isAdmin" FROM "StayMember" m JOIN "MembershipPeriod" p ON m."stayId"=p."stayId" AND p."memberId"=m.id
       WHERE m."stayId"=$1 AND m."accountId"=$2 AND p.responsibility='MEMBER'
       AND $3::date BETWEEN p."startsOn" AND coalesce(p."endsOn",'infinity'::date)`,
      [stay, account, today],
    );
    check(auth?.isAdmin);
    photo = await encode(b.photo);
    check(photo, 400);
  }
  const me = await resident(q, stay, account, check, read);
  if (b.action === "getAlertCount") return alertCount(q, stay, today);
  if (b.action === "listAlerts") return reconcileAlerts(q, stay, today);
  if (b.action === "staffLinks")
    return q(
      `SELECT p.expense,p.staff,p.period::text,p.method,n.profile->>'name' AS name,n.profile->'roles' AS roles
    FROM "StaffPayment" p JOIN "NestStaff" n ON n."stayId"=p."stayId" AND n.id=p.staff WHERE p."stayId"=$1 AND p.month=$2`,
      [stay, b.month],
    );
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
  check(
    me.isAdmin ||
      b.action === "staffLink" ||
      b.action === "staffPay" ||
      b.action === "staffMark",
  );
  await q(
    "SELECT set_config('hn.actor',$1,true),set_config('hn.action',$2,true)",
    [account, b.action],
  );
  if (b.action === "staffLink") {
    const args = [stay, b.month, b.expense];
    // Only the association changes. Even a finalized ledger stays byte-for-byte intact.
    const [bill] = await q(
      `SELECT e.kind,e."payerId" AS payer,e."startsOn"::text AS date,e."amountPaise"::int AS amount,m.revision
    FROM "Expense" e JOIN "StayMonth" m USING ("stayId",month)
    WHERE e."stayId"=$1 AND e.month=$2 AND e.id=$3 AND e."approvedAt" IS NOT NULL`,
      args,
    );
    check(bill && (me.isAdmin || me.id === bill.payer));
    check(staffKind(bill.kind) && b.revision === bill.revision, 409);
    const [old] = await q(
      'SELECT staff,period::text,method FROM "StaffPayment" WHERE "stayId"=$1 AND month=$2 AND expense=$3',
      args,
    );
    check(
      b.previous
        ? old?.staff === b.previous.staff &&
            old.period === b.previous.period &&
            old.method === b.previous.method
        : !old,
      409,
    );
    if (!b.next) {
      check(old, 409);
      await q(
        'DELETE FROM "StaffPayment" WHERE "stayId"=$1 AND month=$2 AND expense=$3',
        args,
      );
      return {};
    }
    const { staff, period: salaryMonth, method, version } = b.next;
    const [person] = await readStaff(q, stay, salaryMonth, staff);
    check(
      person &&
        person.version === version &&
        person.start <= bill.date &&
        salaryMonth <= b.month,
      409,
    );
    const totals = statement(person, salaryMonth, today);
    const credit =
      old?.staff === staff && old.period === salaryMonth ? bill.amount : 0;
    check(totals.employed && bill.amount <= totals.pending + credit, 409);
    await q(
      `INSERT INTO "StaffPayment" ("stayId",month,expense,staff,period,method) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT ("stayId",month,expense) DO UPDATE SET staff=excluded.staff,period=excluded.period,method=excluded.method`,
      [...args, staff, salaryMonth, method],
    );
    return {};
  }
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
    const data = photo ?? null;
    check(b.photo == null || data, 400);
    if (b.action === "staffAdd") {
      check(b.start <= today, 400);
      await q(
        'INSERT INTO "NestStaff" ("stayId",id,profile,photo,start_date) VALUES ($1,$2,$3,$4,$5)',
        [...key, b.profile, data, b.start],
      );
      await salary(period(b.start), b.amount);
      if (b.first) await salary(period(b.start), b.first, true);
    } else {
      const rows = await q(
        'UPDATE "NestStaff" SET profile=$3,photo=CASE WHEN $4 THEN $5 ELSE photo END,version=version+1 WHERE "stayId"=$1 AND id=$2 AND version=$6 AND end_date IS NULL RETURNING id',
        [...key, b.profile, b.photo !== undefined, data, b.version],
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
    const expense = paymentId ?? randomUUID(),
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
        split: b.split,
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
