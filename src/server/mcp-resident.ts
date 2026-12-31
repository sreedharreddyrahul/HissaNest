import { splitInput, type Split } from "../contracts/split.ts";
import { allocate } from "../domain/splits.ts";
import { z } from "zod";
import { indiaToday } from "../domain/ledger.ts";
import { marks, period, statement } from "../domain/staff.ts";
import { salaryAlerts } from "./alerts.ts";
import { scheduledBills, coveredElsewhere } from "./bill-data.ts";
import type { Grant } from "./changes.ts";
import type { Query } from "./db.ts";
import { ToolError, monthInput } from "./mcp-input.ts";
import { resident } from "./resident.ts";
import { readStaff } from "./staff-data.ts";

export function ensure(
  value: unknown,
  code = "PRECONDITION_FAILED",
): asserts value {
  if (!value) throw new ToolError(code);
}
export async function currentResident(q: Query, g: Grant, stay: string) {
  ensure(g.stays.includes(stay), "NOT_FOUND");
  return resident(q, stay, g.account, (v) => ensure(v, "FORBIDDEN"), true);
}
export const bills = ["stays:read", "bills:read"],
  staff = ["stays:read", "staff:read"],
  salary = [...staff, "staff:salary:read"],
  attendance = [...staff, "staff:attendance:read"];
const id = z.uuid(),
  date = z.iso.date().regex(/^20/),
  money = z.int(),
  text = z.string(),
  object = z.strictObject;
const stay = { stayId: id },
  paging = {
    limit: z.int().min(1).max(100).optional(),
    cursor: text.max(128).optional(),
  },
  next = { nextCursor: text.nullable() };
const bill = {
  billId: id,
  name: text,
  kind: text,
  merchantId: text,
  scheduleVersion: z.int(),
};
const invoice = object({
  ...bill,
  period: date,
  version: z.int(),
  due: date,
  issued: date.nullable(),
  amountPaise: money.nullable(),
  paid: z.boolean(),
  expenseId: id.nullable().optional(),
  paymentMonth: date.nullable().optional(),
});
const cycle = { ...stay, billId: id, period: monthInput };
const person = {
  staffId: id,
  name: text,
  roles: z.array(text),
  version: z.int(),
};
const alert = object({
  kind: z.enum(["bill", "salary"]),
  referenceId: id,
  name: text,
  period: date,
  due: date,
  amountPaise: money.nullable(),
  resolved: z.boolean(),
});
const alerts = ["stays:read", "alerts:read"];
type Spec = [string, string, string[], z.ZodRawShape, z.ZodRawShape];
export const residentReads: Spec[] = [
  [
    "list_recurring_bills",
    "Active schedules, cadence in months and fixed amounts in paise. Null means variable.",
    bills,
    { ...stay, ...paging },
    {
      schedules: z.array(
        object({
          ...bill,
          first: date,
          intervalMonths: z.int(),
          amountPaise: money.nullable(),
        }),
      ),
      ...next,
    },
  ],
  [
    "list_bill_invoices",
    "Invoices by original billing month. Null amount means unknown.",
    bills,
    { ...stay, month: monthInput, paid: z.boolean().optional(), ...paging },
    { month: date, invoices: z.array(invoice), ...next },
  ],
  [
    "get_bill_invoice",
    "One invoice by billId and original period (YYYY-MM).",
    bills,
    cycle,
    { invoice },
  ],
  [
    "preview_bill_payment",
    "Preview a full payment on date YYYY-MM-DD, including away residents. Use the returned payment month and revision.",
    [...bills, "ledger:read"],
    { ...cycle, date, split: splitInput },
    {
      invoice,
      month: date,
      revision: z.int(),
      payerId: id,
      shares: z.record(id, money),
    },
  ],
  [
    "list_nest_staff",
    "Staff names, roles and current employment status.",
    staff,
    { ...stay, ...paging },
    { staff: z.array(object({ ...person, active: z.boolean() })), ...next },
  ],
  [
    "get_staff_salary_statement",
    "Monthly salaries, paid and remaining amounts in paise. Optionally filter by staffId.",
    salary,
    { ...stay, month: monthInput, staffId: id.optional(), ...paging },
    {
      month: date,
      statements: z.array(
        object({
          ...person,
          due: date,
          salaryPaise: money,
          paidPaise: money,
          pendingPaise: money,
          status: text,
          expenseIds: z.array(id).optional(),
        }),
      ),
      ...next,
    },
  ],
  [
    "get_staff_attendance",
    "Recorded days for one staff member and counts by status.",
    attendance,
    { ...stay, month: monthInput, staffId: id },
    {
      staffId: id,
      month: date,
      days: z.record(date, z.enum(marks)),
      counts: z.record(z.enum(marks), z.int()),
    },
  ],
  [
    "list_alerts",
    "Active reminders by default. Set resolved to true for retained resolutions. Only permitted domains are included.",
    alerts,
    { ...stay, resolved: z.boolean().optional(), ...paging },
    { alerts: z.array(alert), ...next },
  ],
  [
    "get_pending_dues",
    "Active reminders across permitted domains. Unknown amounts are counted separately. Totals cover all pages.",
    alerts,
    { ...stay, ...paging },
    {
      dues: z.array(alert),
      knownTotalPaise: money,
      unknownCount: z.int(),
      ...next,
    },
  ],
];
export function canReadAlerts(g: Grant) {
  return [bills, salary].some((group) =>
    group.every((s) => g.scopes.includes(s)),
  );
}

// Project missing occurrences using the same recurrence as the scheduler. No inserts on MCP reads.
export async function invoices(q: Query, stay: string, month?: string) {
  return q(
    `WITH scheduled("stayId",bill,period,profile,due,amount) AS (${scheduledBills}),
 occurrences AS (
 SELECT "stayId",bill,period,profile,due,amount,issued,version FROM "BillOccurrence" WHERE "stayId"=$1
 UNION ALL SELECT s.*,NULL::date,1 FROM scheduled s WHERE NOT EXISTS
 (SELECT FROM "BillOccurrence" x WHERE x."stayId"=s."stayId" AND x.bill=s.bill AND x.period=s.period))
 SELECT o.bill AS "billId",o.period::text,o.profile->>'name' AS name,o.profile->>'kind' AS kind,o.profile->>'merchant' AS "merchantId",r.version AS "scheduleVersion",o.version,o.due::text,o.issued::text,o.amount AS "amountPaise",p.expense IS NOT NULL AS paid,p.expense AS "expenseId",p.month::text AS "paymentMonth",
 (a.reference IS NOT NULL AND (a."resolvedAt" IS NULL OR (a."resolvedAt" AT TIME ZONE 'Asia/Kolkata')::date>=date_trunc('month',$2::date)-interval '1 month')) AS retained,
 o.due <= $2::date+3 AS imminent
 FROM occurrences o JOIN "RecurringBill" r ON r."stayId"=o."stayId" AND r.id=o.bill
 LEFT JOIN "BillPayment" p ON p."stayId"=o."stayId" AND p.bill=o.bill AND p.period=o.period
 LEFT JOIN "NestAlert" a ON a."stayId"=o."stayId" AND a.kind='bill' AND a.reference=o.bill AND a.period=o.period
 WHERE ($3::date IS NULL OR o.period=$3) AND (p.expense IS NOT NULL OR NOT ${coveredElsewhere}) ORDER BY o.due,o.bill,o.period`,
    [stay, indiaToday(), month ?? null],
  );
}
export async function paymentSplit(
  q: Query,
  stay: string,
  me: string,
  date: string,
  amount: number,
  split?: Split,
) {
  ensure(date <= indiaToday() && amount > 0);
  const rows = await q(
    `SELECT m.id,m."displayName" AS name FROM "MembershipPeriod" p JOIN "StayMember" m ON m."stayId"=p."stayId" AND m.id=p."memberId" WHERE p."stayId"=$1 AND p.responsibility='MEMBER' AND p."startsOn"<=$2 AND (p."endsOn" IS NULL OR (p."endsOn">=$2 AND m."accountId" IS NOT NULL)) ORDER BY m.id`,
    [stay, date],
  );
  const participants = rows.map((r) => r.id);
  ensure(
    participants.includes(me) &&
      amount >= participants.length &&
      participants.length <= 100,
  );
  const [ledger] = await q(
    'SELECT revision,status FROM "StayMonth" WHERE "stayId"=$1 AND month=$2',
    [stay, period(date)],
  );
  ensure(!ledger || ledger.status === "OPEN");
  const allocation = allocate(amount, participants, split);
  ensure(!allocation.error, "INVALID_INPUT");
  return {
    participants,
    rows,
    shares: allocation.shares,
    revision: ledger?.revision ?? 0,
  };
}
export async function readResident(
  q: Query,
  g: Grant,
  name: string,
  a: Record<string, any>,
  page: <T>(rows: T[]) => { items: T[]; nextCursor: string | null },
) {
  const { stayId: stay, month, staffId } = a,
    me = await currentResident(q, g, stay),
    today = indiaToday(),
    ledger = g.scopes.includes("ledger:read");
  function list(key: string, rows: object[]) {
    const { items, nextCursor } = page(rows);
    return { [key]: items, nextCursor };
  }
  switch (name) {
    case "list_recurring_bills":
      return list(
        "schedules",
        await q(
          `SELECT id AS "billId",version AS "scheduleVersion",profile->>'name' AS name,profile->>'kind' AS kind,profile->>'merchant' AS "merchantId",profile->>'first' AS first,(profile->>'interval')::int AS "intervalMonths",(profile->>'amount')::int AS "amountPaise" FROM "RecurringBill" WHERE "stayId"=$1 AND NOT archived ORDER BY id`,
          [stay],
        ),
      );
    case "list_bill_invoices":
    case "get_bill_invoice":
    case "preview_bill_payment": {
      const rows = (await invoices(q, stay, month ?? a.period)).map(
        ({ retained, imminent, paymentMonth, expenseId, ...rest }) =>
          ({
            ...rest,
            ...(ledger ? { expenseId, paymentMonth } : {}),
          }) as z.infer<typeof invoice>,
      );
      if (name === "list_bill_invoices")
        return {
          month,
          ...list(
            "invoices",
            rows.filter((r) => a.paid === undefined || a.paid === r.paid),
          ),
        };
      const row = rows.find((r) => r.billId === a.billId);
      ensure(row, "NOT_FOUND");
      if (name === "get_bill_invoice") return { invoice: row };
      ensure(!row.paid && row.amountPaise);
      const { revision, shares } = await paymentSplit(
        q,
        stay,
        me.id,
        a.date,
        row.amountPaise,
        a.split,
      );
      return {
        invoice: row,
        revision,
        shares,
        payerId: me.id,
        month: period(a.date),
      };
    }
    case "list_nest_staff":
      return list(
        "staff",
        await q(
          `SELECT id AS "staffId",version,profile->>'name' AS name,profile->'roles' AS roles,$2::date BETWEEN start_date AND coalesce(end_date,'infinity'::date) AS active FROM "NestStaff" WHERE "stayId"=$1 ORDER BY id`,
          [stay, today],
        ),
      );
    case "get_staff_salary_statement": {
      const people = await readStaff(q, stay, month, staffId);
      ensure(!staffId || people.length, "NOT_FOUND");
      return {
        month,
        ...list(
          "statements",
          people.flatMap((p) => {
            const s = statement(p, month, today);
            return s.employed
              ? [
                  {
                    staffId: p.id,
                    name: p.profile.name,
                    roles: p.profile.roles,
                    version: p.version,
                    due: s.deadline,
                    salaryPaise: s.salary,
                    paidPaise: s.paid,
                    pendingPaise: s.pending,
                    status: s.status,
                    ...(ledger
                      ? { expenseIds: p.payments.map((x) => x.expense).sort() }
                      : {}),
                  },
                ]
              : [];
          }),
        ),
      };
    }
    case "get_staff_attendance": {
      const [p] = await q(
        `SELECT coalesce((SELECT json_object_agg(day,status) FROM "StaffAttendance" WHERE "stayId"=$1 AND staff=$2 AND day>=$3::date AND day<$3::date+interval '1 month'),'{}') AS days FROM "NestStaff" WHERE "stayId"=$1 AND id=$2`,
        [stay, staffId, month],
      );
      ensure(p, "NOT_FOUND");
      return {
        staffId,
        month,
        days: p.days,
        counts: Object.fromEntries(
          marks.map((mark) => [
            mark,
            Object.values(p.days).filter((d) => d === mark).length,
          ]),
        ),
      };
    }
    case "list_alerts":
    case "get_pending_dues": {
      const rows: z.infer<typeof alert>[] = [];
      if (bills.every((s) => g.scopes.includes(s)))
        for (const r of await invoices(q, stay))
          if (r.imminent && (!r.paid || r.retained))
            rows.push({
              kind: "bill",
              referenceId: r.billId,
              name: r.name,
              period: r.period,
              due: r.due,
              amountPaise: r.amountPaise,
              resolved: r.paid,
            });
      if (salary.every((s) => g.scopes.includes(s)))
        for (const r of await salaryAlerts(q, stay, today))
          rows.push({
            kind: "salary",
            referenceId: r.staff,
            name: r.name,
            period: r.period,
            due: r.due,
            amountPaise: r.pending,
            resolved: r.resolved,
          });
      const visible = rows
        .filter((r) => r.resolved === (a.resolved ?? false))
        .sort(
          (a, b) =>
            a.due.localeCompare(b.due) ||
            a.referenceId.localeCompare(b.referenceId) ||
            a.period.localeCompare(b.period),
        );
      return name === "list_alerts"
        ? list("alerts", visible)
        : {
            ...list("dues", visible),
            knownTotalPaise: visible.reduce(
              (sum, r) => sum + (r.amountPaise ?? 0),
              0,
            ),
            unknownCount: visible.filter((r) => r.amountPaise === null).length,
          };
    }
  }
}
