import { allocate } from "../domain/splits.ts";
import { splitInput } from "../contracts/split.ts";
import {
  residentChanges,
  residentPlan,
  residentAction,
  applyResident,
} from "./mcp-resident-changes.ts";
import { currentResident } from "./mcp-resident.ts";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { responses, type NestRequest } from "../contracts/nest.ts";
import {
  categories,
  fixed,
  staffKind,
  indiaToday,
  lastDay,
  type Kind,
} from "../domain/ledger.ts";
import { outstanding, splitBreakdown } from "../domain/settlements.ts";
import { hasOutstandingBalance, nestAction } from "./service.ts";
import { validSalaryEdit } from "./staff-data.ts";
import type { Query } from "./db.ts";

import { ToolError, invalidInput, monthInput, monthHint } from "./mcp-input.ts";
export { ToolError } from "./mcp-input.ts";
export type Grant = {
  id: string;
  account: string;
  stays: string[];
  scopes: string[];
};
export const writeScopes = [
  "expenses:write",
  "availability:write",
  "settlements:write",
  "expenses:delete",
  "onboarding:write",
  "members:write",
  "members:remove",
  "bills:write",
  "staff:salary:write",
  "staff:attendance:write",
  "budgets:write",
  "settlements:undo",
];
const id = z.uuid(),
  date = z.iso.date().regex(/^20/);
const base = {
  stayId: id,
  month: monthInput,
  revision: z.int().nonnegative(),
  idempotencyKey: id,
};
const bill = {
  ...base,
  merchantId: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .max(64),
  title: z.string().trim().min(1).max(80),
  date,
  amountPaise: z.int().positive().max(100000000),
  split: splitInput,
  participantIds: z.array(id).min(1).max(100).optional(),
};
const expenseScopes = ["stays:read", "ledger:read", "expenses:write"];
const standard = [
  {
    name: "request_add_expense",
    description:
      "Propose a bill paid by you. Use request_record_staff_payment for staff salaries when available, otherwise use the app. Use list_merchants. Omit participantIds for common bills, otherwise specify all participants.",
    permissions: expenseScopes,
    args: z.strictObject(bill),
  },
  {
    name: "request_update_expense",
    description:
      "Replace your own open-month bill. Supply the full new bill using list_merchants. Omit participantIds only for common bills.",
    permissions: expenseScopes,
    args: z.strictObject({ ...bill, expenseId: id }),
  },
  {
    name: "request_availability_update",
    description:
      "Update only your calendar for inclusive, non-overlapping date ranges.",
    permissions: ["availability:read", "availability:write"],
    args: z.strictObject({
      ...base,
      ranges: z
        .array(
          z.strictObject({
            start: date,
            end: date,
            status: z.enum(["HOME", "AWAY", "UNKNOWN"]),
          }),
        )
        .min(1)
        .max(31),
    }),
  },
  {
    name: "request_record_payment",
    description:
      "Record your existing payment in an open settlement window, capped at the recipient’s pending amount. Optional expenseIds must match the amount. Does not transfer funds.",
    permissions: ["ledger:read", "settlements:write"],
    args: z.strictObject({
      ...base,
      toMemberId: id,
      amountPaise: z.int().positive().max(1_000_000_000_000),
      expenseIds: z.array(id).min(1).max(1000).optional(),
    }),
  },
];
const intent = { idempotencyKey: id },
  target = { ...intent, stayId: id },
  person = z.string().trim().min(1).max(60),
  role = z.enum(["MEMBER", "GUEST"]);
const manage = ["stays:read", "members:write"],
  onboarding = ["onboarding:write"];
const budgetTarget = { ...target, month: base.month, recurring: z.boolean() };
const budgetPermissions = ["budgets:read", "budgets:write"];
const extra = [
  ...(["personal", "nest"] as const).map((scope) => ({
    name: `request_set_${scope}_budget` as const,
    description: `Set the ${scope} limit in INR paise. ${scope === "nest" ? "Admin only. " : ""}Recurring changes apply from this month forward until replaced. Otherwise only the chosen month changes.`,
    permissions: budgetPermissions,
    args: z.strictObject({
      ...budgetTarget,
      limitPaise: z.int().positive().max(1_000_000_000_000),
    }),
  })),
  {
    name: "request_remove_budget",
    description:
      "Disable a Personal or Nest limit for one month or from that month forward. Nest changes require admin.",
    permissions: budgetPermissions,
    args: z.strictObject({
      ...budgetTarget,
      scope: z.enum(["Personal", "Nest"]),
    }),
  },
  {
    name: "request_remove_nestmate",
    description:
      "Admin removes a Nestmate. Requires zero outstanding payments, receivables and credit in all months.",
    permissions: ["stays:read", "members:remove"],
    args: z.strictObject({ ...target, memberId: id }),
  },
  {
    name: "request_create_stay",
    description:
      "Create a Nest as admin. Reconnect to grant access to the new Nest.",
    permissions: onboarding,
    args: z.strictObject({
      ...intent,
      name: person,
      locality: person,
      person,
      date,
    }),
  },
  {
    name: "request_join_stay",
    description:
      "Join a Nest. Enter the private invitation only on the HissaNest review page. Reconnect afterwards.",
    permissions: onboarding,
    args: z.strictObject(intent),
  },
  {
    name: "request_add_housemate",
    description:
      "Admin invites a member or guest. The private link appears only in HissaNest.",
    permissions: manage,
    args: z.strictObject({ ...target, person, role, date }),
  },
  {
    name: "request_invitation",
    description:
      "Admin replaces an unclaimed invitation. Only HissaNest shows the new link.",
    permissions: manage,
    args: z.strictObject({ ...target, memberId: id }),
  },
  {
    name: "request_change_role",
    description:
      "Admin switches a non-admin between guest and member. Existing shares are preserved.",
    permissions: manage,
    args: z.strictObject({ ...target, memberId: id, role }),
  },
  {
    name: "request_transfer_admin",
    description: "Transfer your admin privileges to a linked active member.",
    permissions: manage,
    args: z.strictObject({ ...target, memberId: id }),
  },
  {
    name: "request_remove_expense",
    description: "Remove an expense you paid for in an open month.",
    permissions: ["ledger:read", "expenses:delete"],
    args: z.strictObject({ ...base, expenseId: id }),
  },
  {
    name: "request_undo_settlement",
    description:
      "Reverse one of your recorded payments using a reversible paymentId from list_settlements. No funds move.",
    permissions: ["ledger:read", "settlements:undo"],
    args: z.strictObject({ ...base, paymentId: id }),
  },
] as const;
const changes = [...standard, ...extra, ...residentChanges];
const result = z.strictObject({
  changeId: id,
  status: z.enum(["PENDING", "APPLIED", "REJECTED", "STALE", "EXPIRED"]),
  expiresAt: z.iso.datetime(),
  reviewUrl: z.url().optional(),
  receipt: z
    .strictObject({
      action: z.string(),
      appliedAt: z.iso.datetime(),
      revision: z.int().optional(),
      expenseId: id.optional(),
    })
    .optional(),
});
const status = "get_change_status";
function available(g: Grant) {
  const permitted = changes.filter((c) =>
    c.permissions.every((p) => g.scopes.includes(p)),
  );
  return [
    ...permitted.map((c) => ({ ...c, result })),
    ...(permitted.length
      ? [
          {
            name: status,
            description: "Check a change requested by this connection.",
            args: z.strictObject({ changeId: id }),
            result,
          },
        ]
      : []),
  ];
}
export function changeTools(g: Grant) {
  return available(g).map((t) => {
    const write = t.name.startsWith("request_");
    return {
      name: t.name,
      description:
        t.description +
        ("month" in t.args.shape ? " " + monthHint : "") +
        (write
          ? " Requires browser approval. Use a new UUID per intent and reuse it on retry."
          : ""),
      inputSchema: z.toJSONSchema(t.args, { io: "input" }),
      outputSchema: z.toJSONSchema(t.result),
      annotations: {
        readOnlyHint: !write,
        openWorldHint: false,
        idempotentHint: true,
        destructiveHint: [
          "request_unlink_bill_expense",
          "request_update_staff_expense_link",
          "request_remove_expense",
          "request_remove_nestmate",
          "request_set_personal_budget",
          "request_set_nest_budget",
          "request_remove_budget",
          "request_transfer_admin",
          "request_change_role",
          "request_invitation",
          "request_undo_settlement",
          "request_update_expense",
          "request_record_payment",
          "request_availability_update",
        ].includes(t.name),
      },
    };
  });
}
function requireValue(value: unknown, code = "INVALID_INPUT"): asserts value {
  if (!value) throw new ToolError(code);
}
type Args = z.infer<(typeof standard)[number]["args"]>;
const format = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    n / 100,
  );
async function standardPlan(q: Query, g: Grant, a: Args) {
  const { stayId: stay, month, revision } = a;
  const nest = responses.list
    .parse(await nestAction(q, g.account, { action: "list" }))
    .find((n) => n.id === stay);
  requireValue(nest && g.stays.includes(stay), "NOT_FOUND");
  const view = responses.read.parse(
    await nestAction(q, g.account, { action: "read", stay, month }),
  );
  requireValue(view.revision === revision, "STALE_REVISION");
  const { members, expenses, transfers } = view,
    me = nest.me;
  const participantsForSplit = view.splitParticipants ?? members;
  const member = (id: string) =>
    participantsForSplit.find((m) => m.id === id)?.name ??
    view.relatedNames?.[id] ??
    id;
  const base = { stay, month, revision };
  const details = [
    nest.name + " · " + month.slice(0, 7),
    "Account · " + member(me),
  ];
  let action: Extract<
    NestRequest,
    { action: "expense" | "save" | "recordPayment" }
  >;
  let title: string;
  if ("toMemberId" in a) {
    requireValue(view.settlementOpen, "PRECONDITION_FAILED");
    const mine = transfers.filter((t) => t.from === me);
    const transfer = mine.find((t) => t.to === a.toMemberId && !t.paid);
    requireValue(transfer, "FORBIDDEN");
    requireValue(transfer.recipientReady, "PRECONDITION_FAILED");
    const due = outstanding(transfer),
      ids = a.expenseIds ?? [];
    title = "Record payment";
    details.push(
      format(a.amountPaise) + " paid to " + member(a.toMemberId),
      "Pending after payment · " + format(Math.max(0, due - a.amountPaise)),
    );
    requireValue(a.amountPaise <= due);
    details.push(view.direct ? "Direct" : "Simplified");
    if (ids.length) {
      const selected = splitBreakdown(expenses, me).filter(
        (r) =>
          r.due > 0 &&
          (!view.direct || r.expense.payer === a.toMemberId) &&
          ids.includes(r.expense.id),
      );
      const cleared = new Set(
        mine.flatMap((t) => t.receipts.flatMap((r) => r.expenses)),
      );
      requireValue(
        selected.length === ids.length &&
          !ids.some((i) => cleared.has(i)) &&
          a.amountPaise <= due &&
          selected.reduce((s, r) => s + r.due, 0) === a.amountPaise,
      );
      for (const r of selected)
        details.push(
          r.expense.date + " · " + r.expense.title + " · " + format(r.due),
        );
    }
    details.push(
      "This records a payment you already made. No money will be sent.",
    );
    action = {
      ...base,
      action: "recordPayment",
      amount: a.amountPaise,
      to: a.toMemberId,
      expenses: ids,
    };
  } else {
    requireValue(!view.locked, "MONTH_LOCKED");
    const end = lastDay(month);
    const active = (d: string) =>
      participantsForSplit.filter(
        (m) => m.start <= d && (!m.end || m.end >= d),
      );
    if ("ranges" in a) {
      title = "Update your availability";
      const marks = new Set(
        members.find((m) => m.id === me)?.dates?.split(","),
      );
      const days = Array.from({ length: Number(end.slice(-2)) }, (_, i) => {
        const day = i + 1,
          d = month.slice(0, 8) + String(day).padStart(2, "0");
        return !active(d).some((m) => m.id === me)
          ? "-"
          : marks.has(day + "H")
            ? "H"
            : marks.has(day + "A")
              ? "A"
              : "?";
      });
      const used = new Set<number>();
      for (const r of a.ranges) {
        requireValue(month <= r.start && r.start <= r.end && r.end <= end);
        for (
          let i = Number(r.start.slice(-2)) - 1;
          i < Number(r.end.slice(-2));
          i++
        ) {
          requireValue(!used.has(i) && days[i] !== "-");
          used.add(i);
          days[i] =
            r.status === "UNKNOWN" ? "?" : r.status === "HOME" ? "H" : "A";
        }
        details.push(
          r.start +
            (r.start === r.end ? "" : " to " + r.end) +
            " · " +
            (r.status === "HOME" ? "In Nest" : r.status),
        );
      }
      action = { ...base, action: "save", days: days.join("") };
    } else {
      const [merchant] = await q(
        'SELECT name,"suggestedKind" FROM "Merchant" WHERE id=$1 AND active FOR SHARE',
        [a.merchantId],
      );
      requireValue(
        merchant && a.date >= month && a.date <= end && a.date <= indiaToday(),
      );
      const kind: Kind = merchant.suggestedKind;
      if (staffKind(kind))
        requireValue(
          "expenseId" in a &&
            expenses.some((e) => e.id === a.expenseId && e.kind === kind),
        );
      const eligible = active(a.date);
      requireValue(
        eligible.some((m) => m.id === me) && fixed(kind) !== !!a.participantIds,
      );
      const participants = (
        a.participantIds ??
        eligible.filter((m) => m.role !== "GUEST").map((m) => m.id)
      )
        .slice()
        .sort();
      requireValue(
        participants.length &&
          participants.length <= 100 &&
          participants.length <= a.amountPaise &&
          new Set(participants).size === participants.length &&
          participants.every((i) => eligible.some((m) => m.id === i)),
      );
      const allocation = allocate(a.amountPaise, participants, a.split);
      requireValue(!allocation.error);
      title = "Add expense";
      const showShares = (shares: Record<string, number>) =>
        Object.keys(shares)
          .sort()
          .map((id) => member(id) + " · " + format(shares[id]));
      if ("expenseId" in a) {
        const old = expenses.find((e) => e.id === a.expenseId);
        requireValue(old && old.payer === me, "FORBIDDEN");
        requireValue(
          !(
            await q(
              'SELECT 1 FROM "BillPayment" WHERE "stayId"=$1 AND month=$2 AND expense=$3',
              [stay, month, a.expenseId],
            )
          ).length,
          "PRECONDITION_FAILED",
        );
        requireValue(
          await validSalaryEdit(
            q,
            stay,
            month,
            old.id,
            a.amountPaise,
            kind,
            a.date,
          ),
          "PRECONDITION_FAILED",
        );
        title = "Edit expense";
        details.push(
          "Before · " +
            old.date +
            " · " +
            (old.merchant?.name ?? categories[old.kind]) +
            " · " +
            old.title +
            " · " +
            format(old.amount),
          ...showShares(old.shares),
        );
      }
      details.push(
        "Proposed · " +
          a.date +
          " · " +
          merchant.name +
          " · " +
          categories[kind] +
          " · " +
          a.title +
          " · " +
          format(a.amountPaise),
        ...showShares(allocation.shares),
      );
      action = {
        ...base,
        action: "expense",
        merchant: { id: a.merchantId },
        title: a.title,
        date: a.date,
        kind,
        participants,
        ...(a.split ? { split: a.split } : {}),
        amount: a.amountPaise,
      };
    }
  }
  return { title, details, action, me };
}
type Effects = {
  title: string;
  details: string[];
  action:
    | Parameters<typeof applyResident>[2]
    | Parameters<typeof nestAction>[2]
    | { action: "enterInvitation" };
};
type LabelArgs<T> = T extends { name: infer N; args: infer S extends z.ZodType }
  ? z.infer<S> & { tool: N }
  : never;
type ChangeArgs = LabelArgs<(typeof standard)[number] | (typeof extra)[number]>;
async function plan(
  q: Query,
  g: Grant,
  name: string,
  parsed: z.infer<(typeof changes)[number]["args"]>,
): Promise<Effects> {
  if (residentChanges.some((t) => t.name === name))
    return residentPlan(q, g, name, parsed);
  const a = { ...parsed, tool: name } as ChangeArgs;
  if (a.tool === "request_create_stay" && "locality" in a)
    return {
      title: "Create Nest",
      details: [a.name, a.locality, "Admin · " + a.person + " from " + a.date],
      action: {
        action: "create",
        name: a.name,
        person: a.person,
        locality: a.locality,
        date: a.date,
      },
    };
  if (name === "request_join_stay")
    return {
      title: "Join Nest",
      details: [
        "Enter the invitation privately to check the Nest and your name. This connection will not gain access.",
      ],
      action: { action: "enterInvitation" },
    };
  requireValue("stayId" in a && g.stays.includes(a.stayId), "NOT_FOUND");
  if (standard.some((t) => t.name === name))
    return standardPlan(q, g, a as Args);
  const stay = a.stayId;
  const nest = responses.list
    .parse(await nestAction(q, g.account, { action: "list" }))
    .find((n) => n.id === stay);
  requireValue(nest, "NOT_FOUND");
  const details = [nest.name + " · " + nest.locality];
  if ("recurring" in a) {
    const scope =
      "scope" in a
        ? a.scope
        : a.tool === "request_set_nest_budget"
          ? "Nest"
          : "Personal";
    requireValue(scope === "Personal" || nest.isAdmin, "FORBIDDEN");
    const { month, recurring } = a;
    requireValue(!recurring || month.slice(0, 7) >= indiaToday().slice(0, 7));
    const [locked] = await q(
      `SELECT 1 FROM "StayMonth" WHERE "stayId"=$1 AND month=$2 AND status='FINALIZED'`,
      [stay, month],
    );
    requireValue(!locked, "MONTH_LOCKED");
    const current = responses.getBudgets.parse(
      await nestAction(q, g.account, { action: "getBudgets", stay, month }),
    )[scope];
    requireValue(current, "FORBIDDEN");
    const limitPaise = "limitPaise" in a ? a.limitPaise : null;
    const label = (n: number | null) => (n === null ? "Off" : format(n));
    details.push(
      scope + " budget · " + month.slice(0, 7),
      label(current.limitPaise) + " → " + label(limitPaise),
      recurring
        ? "From this month until replaced. Replaces this month’s override."
        : "This month only.",
    );
    // Detect a changed underlying default even when an override masks it.
    const snapshot = await q(
      `SELECT month::text,recurring,"limitPaise" FROM "Budget" WHERE "stayId"=$1 AND "memberId" IS NOT DISTINCT FROM $2::uuid AND (month=$3 OR (recurring AND month=(SELECT max(month) FROM "Budget" WHERE "stayId"=$1 AND "memberId" IS NOT DISTINCT FROM $2::uuid AND recurring AND month<$3))) ORDER BY month,recurring`,
      [stay, scope === "Personal" ? nest.me : null, month],
    );
    return {
      title: limitPaise === null ? "Disable budget" : "Set budget",
      details,
      action: {
        action: "setBudget",
        stay,
        month,
        scope,
        recurring,
        limitPaise,
      },
      ...{ snapshot },
    };
  }
  if ("month" in a) {
    const { month, revision } = a;
    const v = responses.read.parse(
      await nestAction(q, g.account, { action: "read", stay, month }),
    );
    requireValue(v.revision === revision, "STALE_REVISION");
    const who = (id: string) =>
      v.members.find((m) => m.id === id)?.name ?? v.relatedNames?.[id] ?? id;
    details.push(month.slice(0, 7), "Account · " + who(nest.me));
    if ("expenseId" in a) {
      const e = v.expenses.find((e) => e.id === a.expenseId);
      requireValue(!v.locked && e && e.payer === nest.me, "FORBIDDEN");
      details.push(
        e.date + " · " + e.title + " · " + format(e.amount),
        ...Object.entries(e.shares).map(
          ([id, n]) => who(id) + " · " + format(n),
        ),
      );
      return {
        title: "Remove expense and its shares",
        details,
        action: {
          action: "removeExpense",
          expense: e.id,
          stay,
          month,
          revision,
        },
      };
    }
    if ("paymentId" in a) {
      const [p] = await q(
        `SELECT "creditorId" AS creditor,("appliedPaise"+surplus)::float8 AS amount,at FROM "Settlement" WHERE "stayId"=$1 AND month=$2 AND "debtorId"=$3 AND id=$4 AND origin IS NULL AND remaining=surplus AND EXISTS (SELECT 1 FROM "StayMember" m WHERE m."stayId"=$1 AND m.id="Settlement"."creditorId" AND m."accountId" IS NOT NULL)`,
        [stay, month, nest.me, a.paymentId],
      );
      requireValue(v.settlementOpen && p, "PRECONDITION_FAILED");
      details.push(
        format(p.amount) + " to " + who(p.creditor),
        new Date(p.at).toISOString(),
        "Removes the payment record and any unused credit. No funds move.",
      );
      return {
        title: "Undo recorded payment",
        details,
        action: {
          action: "undoPayment",
          stay,
          month,
          revision,
          payment: a.paymentId,
        },
      };
    }
    throw new ToolError("INVALID_INPUT");
  }
  requireValue(nest.isAdmin, "FORBIDDEN");
  if ("person" in a) {
    details.push(
      a.person + " · " + a.role + " from " + a.date,
      "Copy the private link after approval. It expires in 48 hours.",
    );
    return {
      title: "Invite to Nest",
      details,
      action: {
        action: "add",
        stay,
        person: a.person,
        date: a.date,
        role: a.role,
      },
    };
  }
  requireValue("memberId" in a);
  const member = a.memberId;
  const [p] = await q(
    `SELECT m."displayName" AS name,m."accountId" IS NOT NULL AS linked,p.responsibility AS role,p."startsOn"::text AS start,i.expires::text AS previous
  FROM "StayMember" m JOIN "MembershipPeriod" p ON p."stayId"=m."stayId" AND p."memberId"=m.id
  LEFT JOIN "Invite" i ON i."stayId"=m."stayId" AND i."memberId"=m.id
  WHERE m."stayId"=$1 AND m.id=$2 AND NOT m."isAdmin" AND p."endsOn" IS NULL`,
    [stay, member],
  );
  requireValue(p, "NOT_FOUND");
  details.push(p.name + " · " + p.role + " since " + p.start);
  if (name === "request_remove_nestmate") {
    requireValue(
      !(await hasOutstandingBalance(q, stay, member)),
      "OUTSTANDING_BALANCE",
    );
    return {
      title: "Remove Nestmate",
      details: [
        ...details,
        p.linked
          ? "Ends access to this Nest. Previous expenses are preserved."
          : "Cancels their invitation and ends membership.",
      ],
      action: { action: "removeMember", stay, member },
    };
  }
  if (name === "request_invitation") {
    requireValue(!p.linked, "PRECONDITION_FAILED");
    return {
      title: "Replace invitation",
      details: [...details, "The previous link will stop working."],
      action: { action: "invite", stay, member },
      ...{ previous: p.previous },
    };
  }
  if ("role" in a) {
    requireValue(p.role !== a.role, "PRECONDITION_FAILED");
    details.push(
      "New role · " + a.role,
      a.role === "MEMBER"
        ? "Grants all Nest history and includes them in common bills."
        : "Limits access to involved bills and excludes them from common bills.",
      "Existing shares stay unchanged.",
    );
    return {
      title: "Change Nest role",
      details,
      action: { action: "changeRole", stay, member, role: a.role },
    };
  }
  requireValue(
    name === "request_transfer_admin" &&
      p.linked &&
      p.role === "MEMBER" &&
      p.start <= indiaToday(),
    "PRECONDITION_FAILED",
  );
  return {
    title: "Transfer admin",
    details: [
      ...details,
      "You will lose admin privileges and remain a member.",
    ],
    action: { action: "transferAdmin", stay, member },
  };
}
type Row = Record<string, any>;
function summary(row: Row, origin: string) {
  const status =
    row.status === "PENDING" && row.expired ? "EXPIRED" : row.status;
  return result.parse({
    changeId: row.id,
    status,
    expiresAt: new Date(row.expires).toISOString(),
    ...(status === "PENDING"
      ? {
          reviewUrl: origin + "/connected-apps?review=" + row.id,
        }
      : {}),
    ...(row.receipt ? { receipt: row.receipt } : {}),
  });
}
const adminTools = new Set([
  "request_set_nest_budget",
  "request_remove_nestmate",
  "request_add_housemate",
  "request_invitation",
  "request_change_role",
  "request_transfer_admin",
]);
async function verifyChangeAccess(
  q: Query,
  g: Grant,
  toolName: string,
  args: Record<string, any>,
  rowStatus?: string,
) {
  if (residentChanges.some((t) => t.name === toolName)) {
    await currentResident(q, g, args.stayId);
    return;
  }
  if (!("stayId" in args)) return;
  requireValue(g.stays.includes(args.stayId), "NOT_FOUND");
  const [m] = await q(
    'SELECT "isAdmin" FROM "StayMember" WHERE "stayId"=$1 AND "accountId"=$2 FOR SHARE',
    [args.stayId, g.account],
  );
  requireValue(m, "NOT_FOUND");
  const requiresAdmin =
    adminTools.has(toolName) ||
    (toolName === "request_remove_budget" && args.scope === "Nest");
  if (
    requiresAdmin &&
    !(toolName === "request_transfer_admin" && rowStatus === "APPLIED")
  )
    requireValue(m.isAdmin, "FORBIDDEN");
}
export async function requestChange(
  q: Query,
  g: Grant,
  name: string,
  input: unknown,
  origin: string,
) {
  const tool = available(g).find((t) => t.name === name);
  requireValue(tool, "FORBIDDEN");
  const parsed = tool.args.safeParse(input);
  if (!parsed.success) invalidInput(parsed.error);
  if ("changeId" in parsed.data) {
    const [row] = await q(
      "SELECT *,expires<=now() AS expired FROM mcp_change WHERE grant_id=$1 AND id=$2",
      [g.id, parsed.data.changeId],
    );
    requireValue(
      row && available(g).some((t) => t.name === row.tool),
      "NOT_FOUND",
    );
    await verifyChangeAccess(q, g, row.tool, row.args, row.status);
    return summary(row, origin);
  }
  requireValue("idempotencyKey" in parsed.data);
  const a = parsed.data as { idempotencyKey: string };
  const [prior] = await q(
    "SELECT *,expires<=now() AS expired FROM mcp_change WHERE grant_id=$1 AND intent=$2",
    [g.id, a.idempotencyKey],
  );
  if (prior) {
    requireValue(
      prior.tool === name && isDeepStrictEqual(prior.args, a),
      "KEY_CONFLICT",
    );
    await verifyChangeAccess(q, g, name, prior.args, prior.status);
    return summary(prior, origin);
  }
  const effects = await plan(q, g, name, a);
  const [row] = await q(
    `INSERT INTO mcp_change(grant_id,intent,tool,args,effects,expires)
 SELECT id,$2,$3,$4,$5,least(expires,now()+interval '10 minutes') FROM mcp_grant WHERE id=$1 AND expires>now()
 ON CONFLICT(grant_id,intent) DO NOTHING RETURNING *`,
    [g.id, a.idempotencyKey, name, JSON.stringify(a), JSON.stringify(effects)],
  );
  requireValue(row, "UNAVAILABLE");
  return summary(row, origin);
}

export async function reviewChange(
  q: Query,
  account: string,
  resource: string,
  origin: string,
  id: string,
  decision: "review" | "approve" | "reject",
  invitation?: string,
) {
  const [row] = await q(
    `SELECT c.*,c.expires<=now() AS expired,g.scopes,g.stays,g.client,coalesce((SELECT label FROM mcp_client WHERE id=g.client),g.client) AS app FROM mcp_change c JOIN mcp_grant g ON g.id=c.grant_id
 WHERE c.id=$1 AND g.account=$2 AND g.resource=$3 AND g.access IS NOT NULL AND g.expires>now() FOR UPDATE OF g,c`,
    [id, account, resource],
  );
  requireValue(row, "NOT_FOUND");
  const g = { account, id: row.grant_id, scopes: row.scopes, stays: row.stays };
  const tool = changes.find((t) => t.name === row.tool);
  requireValue(
    tool && tool.permissions.every((p) => g.scopes.includes(p)),
    "FORBIDDEN",
  );
  if (decision === "review")
    await verifyChangeAccess(q, g, row.tool, row.args, row.status);
  if (summary(row, origin).status !== "PENDING") return summary(row, origin);
  let invitationCode: string | undefined;
  if (decision === "review")
    return {
      ...summary(row, origin),
      title: row.effects.title,
      details: [row.app + " · " + row.client, ...row.effects.details],
      join: row.tool === "request_join_stay",
    };
  let status = "REJECTED",
    receipt = null;
  if (decision === "approve") {
    const a = tool.args.parse(row.args);
    if ("stayId" in a)
      await q('SELECT id FROM "Stay" WHERE id=$1 FOR UPDATE', [a.stayId]);
    let current;
    try {
      current = await plan(q, g, row.tool, a);
    } catch (e) {
      if (!(e instanceof ToolError)) throw e;
    }
    status = "STALE";
    if (current && isDeepStrictEqual(current, row.effects)) {
      const target =
        current.action.action === "expense"
          ? "expenseId" in a
            ? { id: z.uuid().parse(a.expenseId), edit: true }
            : { id: randomUUID(), edit: false }
          : undefined;
      await q("SAVEPOINT hn_apply");
      try {
        await q("SELECT set_config('hn.source',$1,true)", [
          "MCP · " + row.app + " · " + row.client,
        ]);
        const action =
          current.action.action === "enterInvitation"
            ? {
                action: "join" as const,
                code: z
                  .string()
                  .regex(/^[\w-]{43}$/)
                  .parse(invitation),
              }
            : current.action;
        const applied = residentAction(action)
          ? await applyResident(q, account, action)
          : await nestAction(q, account, action, target);
        await q("RELEASE SAVEPOINT hn_apply");
        if (action.action === "add" || action.action === "invite")
          invitationCode = responses.invite.parse(applied).code;
        status = "APPLIED";
        receipt = {
          action: row.tool,
          revision:
            "revision" in a && "stayId" in a && "month" in a
              ? (
                  await q(
                    'SELECT revision FROM "StayMonth" WHERE "stayId"=$1 AND month=$2',
                    [a.stayId, a.month],
                  )
                )[0]?.revision
              : undefined,
          appliedAt: new Date().toISOString(),
          expenseId:
            target?.id ??
            ("expenseId" in applied ? applied.expenseId : undefined),
        };
      } catch (e) {
        await q("ROLLBACK TO SAVEPOINT hn_apply");
        await q("RELEASE SAVEPOINT hn_apply");
        if (e instanceof Error && "status" in e && e.status === 409) {
          status = "STALE";
        } else {
          throw e;
        }
      }
    }
  }
  const [saved] = await q(
    "UPDATE mcp_change SET status=$2,receipt=$3 WHERE id=$1 AND expires>clock_timestamp() RETURNING *",
    [id, status, receipt ? JSON.stringify(receipt) : null],
  );
  requireValue(saved, "EXPIRED");
  return { ...summary(saved, origin), invitationCode };
}
