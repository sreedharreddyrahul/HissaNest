import { resident } from "./resident.ts";
import { randomUUID } from "node:crypto";
import type { BillRequest } from "../contracts/bills.ts";
import type { NestRequest } from "../contracts/nest.ts";
import { indiaToday } from "../domain/ledger.ts";
import { period } from "../domain/staff.ts";
import {
  billsNeedGeneration,
  generateBills,
  billAlerts,
  duplicateSchedule,
  coveredElsewhere,
} from "./bill-data.ts";
import type { Query } from "./db.ts";
import { mutate } from "./ledger.ts";

export function isBill(b: NestRequest): b is BillRequest {
  return b.action.startsWith("bill");
}
type Check = (ok: unknown, status?: number) => asserts ok;

export async function billAction(
  q: Query,
  account: string,
  b: BillRequest,
  check: Check,
  paymentId?: string,
) {
  const { stay } = b,
    today = indiaToday();
  const me = await resident(q, stay, account, check, b.action === "billList");
  if (b.action === "billList") {
    if (await billsNeedGeneration(q, stay, today)) {
      await q(
        "SELECT set_config('hn.actor',$1,true),set_config('hn.action',$2,true)",
        [account, b.action],
      );
      await generateBills(q, stay, today);
    }
    const schedules = await q(
      'SELECT id AS bill,version,profile FROM "RecurringBill" WHERE "stayId"=$1 AND NOT archived ORDER BY profile->>\'name\'',
      [stay],
    );
    const rows = await q(
      `SELECT o.bill,o.period::text,o.profile,r.version AS "scheduleVersion",o.due::text,o.number,o.issued::text,o.amount,o.version,
 CASE WHEN p.expense IS NOT NULL THEN json_build_object('expense',p.expense,'date',e."startsOn"::text,'payer',e."payerId",'name',m."displayName") END AS payment
 FROM "BillOccurrence" o LEFT JOIN "BillPayment" p USING ("stayId",bill,period) JOIN "RecurringBill" r ON r."stayId"=o."stayId" AND r.id=o.bill
 LEFT JOIN "Expense" e ON e."stayId"=p."stayId" AND e.month=p.month AND e.id=p.expense
 LEFT JOIN "StayMember" m ON m."stayId"=e."stayId" AND m.id=e."payerId"
 WHERE o."stayId"=$1 AND (p.expense IS NOT NULL OR NOT ${coveredElsewhere}) ORDER BY o.due,o.bill`,
      [stay],
    );
    return { schedules, rows };
  }
  await q(
    "SELECT set_config('hn.actor',$1,true),set_config('hn.action',$2,true)",
    [account, b.action],
  );
  if (b.action === "billAdd" || b.action === "billEdit") {
    check(me.isAdmin);
    const duplicates = await q(duplicateSchedule, [
      stay,
      b.profile,
      b.action === "billEdit" ? b.bill : null,
    ]);
    check(!duplicates.length, 422);
  }
  if (b.action === "billAdd") {
    await q(
      'INSERT INTO "RecurringBill" ("stayId",id,profile) VALUES ($1,$2,$3)',
      [stay, randomUUID(), b.profile],
    );
  } else if (b.action === "billEdit" || b.action === "billArchive") {
    check(me.isAdmin);
    await generateBills(q, stay, today);
    const archive = b.action === "billArchive";
    if (!archive) check(period(b.profile.first) > period(today), 400);
    const updated = await q(
      `UPDATE "RecurringBill" SET archived=$4,profile=coalesce($5::jsonb,profile),version=version+1
 WHERE "stayId"=$1 AND id=$2 AND version=$3 AND NOT archived RETURNING id`,
      [stay, b.bill, b.version, archive, archive ? null : b.profile],
    );
    check(updated.length, 409);
    await q(
      `DELETE FROM "BillOccurrence" o WHERE "stayId"=$1 AND bill=$2 AND period>$3 AND version=1
 AND NOT EXISTS (SELECT FROM "BillPayment" p WHERE p."stayId"=o."stayId" AND p.bill=o.bill AND p.period=o.period)`,
      [stay, b.bill, period(today)],
    );
  } else {
    const args = [stay, b.bill, b.period, b.version];
    const [o] = await q(
      `SELECT o.profile,o.amount,p.expense,r.version AS "scheduleVersion",${coveredElsewhere} AS covered FROM "BillOccurrence" o LEFT JOIN "BillPayment" p USING ("stayId",bill,period) JOIN "RecurringBill" r ON r."stayId"=o."stayId" AND r.id=o.bill
 WHERE o."stayId"=$1 AND o.bill=$2 AND o.period=$3 AND o.version=$4`,
      args,
    );
    check(
      o &&
        o.scheduleVersion === (b.scheduleVersion ?? 1) &&
        (b.action === "billUnlink" ? o.expense === b.expense : !o.expense),
      409,
    );
    if (b.action !== "billUnlink") check(!o.covered, 422);
    if (b.action === "billInvoice") {
      check(!b.issued || b.issued <= today, 400);
      const changed = await q(
        `UPDATE "BillOccurrence" SET version=version+1,number=$5,issued=$6,due=$7,amount=$8
 WHERE "stayId"=$1 AND bill=$2 AND period=$3 AND version=$4 AND ($5='' OR NOT EXISTS
 (SELECT FROM "BillOccurrence" WHERE "stayId"=$1 AND bill=$2 AND period<>$3 AND lower(number)=lower($5))) RETURNING bill`,
        [...args, b.number, b.issued, b.due, b.amount],
      );
      check(changed.length, 409);
    } else {
      const expense =
        b.action === "billPay" ? (paymentId ?? randomUUID()) : b.expense;
      if (b.action === "billPay") {
        check(b.amount === o.amount, 409);
        await mutate(
          q,
          {
            action: "expense",
            stay,
            month: b.month,
            date: b.date,
            revision: b.revision,
            amount: b.amount,
            participants: b.participants,
            split: b.split,
            title: o.profile.name,
            kind: o.profile.kind,
            merchant: { id: o.profile.merchant },
          },
          { id: me.id, isAdmin: me.isAdmin },
          check,
          { id: expense, edit: false },
        );
      } else {
        const [e] = await q(
          `SELECT "payerId" AS payer,"amountPaise"::int AS amount,kind,"merchantId" AS merchant,revision,rule FROM "Expense" JOIN "StayMonth" USING ("stayId",month)
 WHERE "stayId"=$1 AND month=$2 AND id=$3 AND "approvedAt" IS NOT NULL`,
          [stay, b.month, expense],
        );
        check(e && (me.isAdmin || e.payer === me.id));
        if (b.action === "billLink") {
          check(
            e.amount === o.amount &&
              e.kind === o.profile.kind &&
              e.merchant === o.profile.merchant &&
              ["OWNERS_EQUAL", "MANUAL"].includes(e.rule) &&
              e.revision === b.revision,
            409,
          );
        }
      }
      const params = [stay, b.bill, b.period, b.month, expense];
      const changed = await q(
        b.action === "billUnlink"
          ? 'DELETE FROM "BillPayment" WHERE "stayId"=$1 AND bill=$2 AND period=$3 AND month=$4 AND expense=$5 RETURNING bill'
          : 'INSERT INTO "BillPayment" VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING bill',
        params,
      );
      check(changed.length, 409);
    }
    if (b.action !== "billInvoice")
      await q(
        'UPDATE "BillOccurrence" SET version=version+1 WHERE "stayId"=$1 AND bill=$2 AND period=$3 AND version=$4',
        args,
      );
  }
  await billAlerts(q, stay, today);
  return {};
}
