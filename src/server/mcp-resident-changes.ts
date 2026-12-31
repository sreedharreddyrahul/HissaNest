import { splitInput, type Split } from "../contracts/split.ts";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { indiaToday, staffKind } from "../domain/ledger.ts";
import { marks, methods, period, statement } from "../domain/staff.ts";
import type { BillRequest } from "../contracts/bills.ts";
import type { StaffRequest } from "../contracts/staff.ts";
import { monthInput } from "./mcp-input.ts";
import {
  attendance,
  bills,
  currentResident,
  ensure,
  invoices,
  paymentSplit,
  salary,
} from "./mcp-resident.ts";
import type { Grant } from "./changes.ts";
import type { Query } from "./db.ts";
import { readStaff } from "./staff-data.ts";
import { billAction } from "./bills.ts";
import { staffAction } from "./staff.ts";
import { generateBills } from "./bill-data.ts";
import { reconcileAlerts } from "./alerts.ts";

const id = z.uuid(),
  version = z.int().positive(),
  date = z.iso.date().regex(/^20/),
  method = z.enum(methods),
  amountPaise = z.int().positive().max(100000000);
const base = { stayId: id, idempotencyKey: id },
  cycle = {
    ...base,
    billId: id,
    period: monthInput,
    version,
    scheduleVersion: version,
  };
const ledger = { month: monthInput, revision: z.int().nonnegative() },
  link = { ...ledger, expenseId: id },
  pay = { ...ledger, date, amountPaise, split: splitInput };
const billWrite = [...bills, "bills:write"],
  expense = ["ledger:read", "expenses:write"],
  billPayment = [...billWrite, ...expense],
  staffPayment = [...salary, "staff:salary:write", ...expense];
const args = z.strictObject;
export const residentChanges = [
  {
    name: "request_update_bill_invoice",
    description:
      "Replace amount in paise, due and issued dates for an unpaid period. Use null for unknown amount or issue date. Invoice number is preserved.",
    permissions: billWrite,
    args: args({
      ...cycle,
      amountPaise: amountPaise.nullable(),
      issued: date.nullable(),
      due: date,
    }),
  },
  {
    name: "request_record_bill_payment",
    description:
      "Record your full payment already made. Use preview_bill_payment first. Month and revision refer to payment date.",
    permissions: billPayment,
    args: args({ ...cycle, ...pay }),
  },
  {
    name: "request_link_bill_expense",
    description:
      "Link an existing matching common expense from month to an unpaid invoice period. Payer or admin only.",
    permissions: billPayment,
    args: args({ ...cycle, ...link }),
  },
  {
    name: "request_unlink_bill_expense",
    description:
      "Reopen a bill by unlinking its payment. Leaves the expense intact. Payer or admin only.",
    permissions: billPayment,
    args: args({ ...cycle, ...link }),
  },
  {
    name: "request_mark_staff_attendance",
    description: "Set a staff attendance mark on date. Null clears the mark.",
    permissions: [...attendance, "staff:attendance:write"],
    args: args({
      ...base,
      staffId: id,
      date,
      status: z.enum(marks).nullable(),
    }),
  },
  {
    name: "request_record_staff_payment",
    description:
      "Record a full or partial salary payment already made. Supply salary period and staff version from the statement. Month and revision refer to the payment date.",
    permissions: staffPayment,
    args: args({
      ...base,
      ...pay,
      staffId: id,
      period: monthInput,
      method,
      version,
    }),
  },
  {
    name: "request_update_staff_expense_link",
    description:
      "Link or correct a salary expense from month. Set next to null to unlink. Payer or admin only.",
    permissions: staffPayment,
    args: args({
      ...base,
      ...link,
      next: args({
        staffId: id,
        period: monthInput,
        method,
        version,
      }).nullable(),
    }),
  },
] as const;
type Action = Extract<
  BillRequest | StaffRequest,
  {
    action:
      | "billInvoice"
      | "billPay"
      | "billLink"
      | "billUnlink"
      | "staffLink"
      | "staffMark"
      | "staffPay";
  }
>;
const money = (n: number | null) =>
  n === null
    ? "Unknown"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
      }).format(n / 100);
export async function residentPlan(
  q: Query,
  g: Grant,
  name: string,
  input: unknown,
) {
  const spec = residentChanges.find((t) => t.name === name)!;
  const a = spec.args.parse(input),
    stay = a.stayId,
    me = await currentResident(q, g, stay);
  const [nest] = await q('SELECT name FROM "Stay" WHERE id=$1', [stay]);
  const details: string[] = [nest.name];
  function review(title: string, action: Action) {
    return { title, details, action, me: me.id };
  }
  if ("status" in a) {
    const [p] = await q(
      `SELECT n.profile->>'name' AS name,a.status,n.version FROM "NestStaff" n LEFT JOIN "StaffAttendance" a ON a."stayId"=n."stayId" AND a.staff=n.id AND a.day=$3 WHERE n."stayId"=$1 AND n.id=$2 AND $3::date BETWEEN n.start_date AND coalesce(n.end_date,'infinity'::date)`,
      [stay, a.staffId, a.date],
    );
    ensure(p && a.date <= indiaToday());
    details.push(
      p.name + " · " + a.date,
      (p.status ?? "Unmarked") + " → " + (a.status ?? "Unmarked"),
    );
    return {
      ...review("Update staff attendance", {
        action: "staffMark",
        stay,
        staff: a.staffId,
        date: a.date,
        status: a.status,
      }),
      snapshot: p.version,
    };
  }
  let existing;
  if ("expenseId" in a) {
    const [row] = await q(
      `SELECT e.kind,e."merchantId" AS merchant,e.rule,e."amountPaise"::int AS amount,e."payerId" AS payer,e."startsOn"::text AS date,m.revision FROM "Expense" e JOIN "StayMonth" m USING ("stayId",month) WHERE e."stayId"=$1 AND month=$2 AND e.id=$3 AND e."approvedAt" IS NOT NULL`,
      [stay, a.month, a.expenseId],
    );
    ensure(row && (me.isAdmin || row.payer === me.id), "FORBIDDEN");
    ensure(row.revision === a.revision, "STALE_REVISION");
    existing = row;
    details.push(
      "Existing expense · " + row.date + " · " + money(row.amount),
      a.expenseId,
      "The expense stays in the ledger.",
    );
  }
  async function split(payment: {
    month: string;
    date: string;
    amountPaise: number;
    split?: Split;
    revision: number;
  }) {
    ensure(payment.month === period(payment.date));
    const r = await paymentSplit(
      q,
      stay,
      me.id,
      payment.date,
      payment.amountPaise,
      payment.split,
    );
    ensure(r.revision === payment.revision, "STALE_REVISION");
    details.push(
      "You paid " +
        money(payment.amountPaise) +
        " on " +
        payment.date +
        ". No money will be sent.",
      ...r.rows.map((m) => m.name + " · " + money(r.shares[m.id])),
    );
    return r.participants;
  }
  if ("billId" in a) {
    const row = (await invoices(q, stay, a.period)).find(
      (r) => r.billId === a.billId,
    );
    ensure(
      row &&
        row.version === a.version &&
        row.scheduleVersion === a.scheduleVersion,
      "STALE_REVISION",
    );
    const target = {
      stay,
      bill: a.billId,
      version: a.version,
      scheduleVersion: a.scheduleVersion,
      period: a.period,
    };
    details.push(
      row.name + " · " + a.period.slice(0, 7),
      "Due " + row.due + " · " + money(row.amountPaise),
    );
    if (name === "request_unlink_bill_expense" && "expenseId" in a) {
      ensure(row.expenseId === a.expenseId && row.paymentMonth === a.month);
      return review("Unlink payment and reopen invoice", {
        action: "billUnlink",
        ...target,
        month: a.month,
        expense: a.expenseId,
      });
    }
    ensure(!row.paid);
    if ("issued" in a) {
      ensure(!a.issued || a.issued <= indiaToday());
      details.push(
        "New amount " + money(a.amountPaise),
        "Issued " + (a.issued ?? "Unknown") + " · Due " + a.due,
      );
      return review("Update invoice", {
        action: "billInvoice",
        ...target,
        issued: a.issued,
        due: a.due,
        amount: a.amountPaise,
        number: "",
      });
    }
    if ("expenseId" in a) {
      ensure(
        existing &&
          existing.amount === row.amountPaise &&
          existing.merchant === row.merchantId &&
          existing.kind === row.kind &&
          ["OWNERS_EQUAL", "MANUAL"].includes(existing.rule),
      );
      ensure(
        !(
          await q(
            'SELECT 1 FROM "BillPayment" WHERE "stayId"=$1 AND month=$2 AND expense=$3',
            [stay, a.month, a.expenseId],
          )
        ).length,
      );
      return review("Link invoice payment", {
        action: "billLink",
        ...target,
        expense: a.expenseId,
        month: a.month,
        revision: a.revision,
      });
    }
    ensure(row.amountPaise === a.amountPaise);
    if (
      (
        await q(
          `SELECT 1 FROM "Expense" e WHERE e."stayId"=$1 AND e.month=$2 AND e."merchantId"=$3 AND e.kind=$4 AND e."amountPaise"=$5 AND e."approvedAt" IS NOT NULL AND NOT EXISTS(SELECT FROM "BillPayment" p WHERE p."stayId"=$1 AND p.month=e.month AND p.expense=e.id) LIMIT 1`,
          [stay, a.month, row.merchantId, row.kind, a.amountPaise],
        )
      ).length
    )
      details.push(
        "A matching expense exists. Check Expenses and link it instead if this payment was already recorded.",
      );
    return review("Record bill payment", {
      action: "billPay",
      ...target,
      month: a.month,
      date: a.date,
      amount: a.amountPaise,
      revision: a.revision,
      participants: await split(a),
      ...(a.split ? { split: a.split } : {}),
    });
  }
  if ("next" in a) {
    ensure(existing && staffKind(existing.kind));
    const [old] = await q(
      `SELECT p.staff,p.period::text,p.method,n.profile->>'name' AS name FROM "StaffPayment" p JOIN "NestStaff" n ON n."stayId"=p."stayId" AND n.id=p.staff WHERE p."stayId"=$1 AND p.month=$2 AND p.expense=$3`,
      [stay, a.month, a.expenseId],
    );
    ensure(old || a.next);
    if (old)
      details.push(
        "Remove link · " +
          old.name +
          " · " +
          old.period.slice(0, 7) +
          " · " +
          old.method,
      );
    const next = a.next;
    if (next) {
      const [person] = await readStaff(q, stay, next.period, next.staffId);
      ensure(
        person &&
          person.version === next.version &&
          person.start <= existing.date &&
          next.period <= a.month,
      );
      const totals = statement(person, next.period);
      ensure(
        totals.employed &&
          existing.amount <=
            totals.pending +
              (old?.staff === person.id && old.period === next.period
                ? existing.amount
                : 0),
      );
      details.push(
        "New link · " +
          person.profile.name +
          " · " +
          next.period.slice(0, 7) +
          " · " +
          next.method,
        "Outstanding " + money(totals.pending),
      );
    }
    return review("Change salary expense link", {
      action: "staffLink",
      stay,
      expense: a.expenseId,
      month: a.month,
      revision: a.revision,
      previous: old
        ? { staff: old.staff, period: old.period, method: old.method }
        : null,
      next: next
        ? {
            staff: next.staffId,
            period: next.period,
            method: next.method,
            version: next.version,
          }
        : null,
    });
  }
  const [person] = await readStaff(q, stay, a.period, a.staffId);
  ensure(
    person &&
      person.version === a.version &&
      a.date >= person.start &&
      a.date >= a.period,
  );
  const totals = statement(person, a.period);
  ensure(totals.employed && a.amountPaise <= totals.pending);
  details.push(
    person.profile.name + " · " + a.period.slice(0, 7) + " · " + a.method,
    "Outstanding " +
      money(totals.pending) +
      " → " +
      money(totals.pending - a.amountPaise),
  );
  if (
    person.payments.some((p) => p.amount === a.amountPaise && p.date === a.date)
  )
    details.push(
      "Possible duplicate salary payment. Check Expenses before approval.",
    );
  return review("Record salary payment", {
    action: "staffPay",
    stay,
    staff: a.staffId,
    month: a.period,
    date: a.date,
    amount: a.amountPaise,
    method: a.method,
    revision: a.revision,
    version: a.version,
    outstanding: totals.pending,
    participants: await split(a),
    ...(a.split ? { split: a.split } : {}),
  });
}

export function residentAction(a: { action: string }): a is Action {
  return [
    "billInvoice",
    "billPay",
    "billLink",
    "billUnlink",
    "staffLink",
    "staffMark",
    "staffPay",
  ].includes(a.action);
}
export async function applyResident(q: Query, account: string, a: Action) {
  const expenseId =
    a.action === "staffPay" || a.action === "billPay"
      ? randomUUID()
      : undefined;
  if (
    a.action === "staffMark" ||
    a.action === "staffPay" ||
    a.action === "staffLink"
  ) {
    await staffAction(q, account, a, ensureAction, expenseId);
    if (a.action !== "staffMark") await reconcileAlerts(q, a.stay);
    return { expenseId };
  }
  await generateBills(q, a.stay, indiaToday());
  if (a.action === "billInvoice") {
    // Keep the private number entirely inside the approval transaction.
    const [row] = await q(
      'SELECT number FROM "BillOccurrence" WHERE "stayId"=$1 AND bill=$2 AND period=$3',
      [a.stay, a.bill, a.period],
    );
    ensure(row);
    a = { ...a, number: row.number };
  }
  await billAction(q, account, a, ensureAction, expenseId);
  return { expenseId };
}
function ensureAction(v: unknown): asserts v {
  ensure(v);
}
