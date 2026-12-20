import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { responses, type NestRequest } from "../contracts/nest.ts";
import {
  categories,
  equal,
  fixed,
  indiaToday,
  lastDay,
  type Kind,
} from "../domain/ledger.ts";
import { outstanding, splitBreakdown } from "../domain/settlements.ts";
import { nestAction } from "./service.ts";
import type { Query } from "./db.ts";

export class ToolError extends Error {}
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
];
const id = z.uuid(),
  date = z.iso.date().regex(/^20/);
const base = {
  stayId: id,
  month: date.regex(/-01$/),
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
  participantIds: z.array(id).min(1).max(100).optional(),
};
const expenseScopes = ["stays:read", "ledger:read", "expenses:write"];
const changes = [
  {
    name: "request_add_expense",
    description:
      "Propose a bill paid by you. Use list_merchants. Omit participantIds for owner bills, otherwise specify all participants.",
    permissions: expenseScopes,
    args: z.strictObject(bill),
  },
  {
    name: "request_update_expense",
    description:
      "Replace your own open-month bill. Supply the full new bill using list_merchants. Omit participantIds only for owner bills.",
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
      "Record an existing payment you made for a finalized month. Optional expenseIds must exactly match the amount. Excess carries forward. Does not transfer funds.",
    permissions: ["ledger:read", "settlements:write"],
    args: z.strictObject({
      ...base,
      toMemberId: id,
      amountPaise: z.int().positive().max(1_000_000_000_000),
      expenseIds: z.array(id).min(1).max(1000).optional(),
    }),
  },
];
const result = z.strictObject({
  changeId: id,
  status: z.enum(["PENDING", "APPLIED", "REJECTED", "STALE", "EXPIRED"]),
  expiresAt: z.iso.datetime(),
  reviewUrl: z.url().optional(),
  receipt: z
    .strictObject({
      action: z.string(),
      appliedAt: z.iso.datetime(),
      revision: z.int(),
      expenseId: id.optional(),
    })
    .optional(),
});
const status = "get_change_status",
  merchants = "list_merchants";
const catalog = responses.listMerchants;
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
    ...(permitted.some((c) => c.permissions.includes("expenses:write"))
      ? [
          {
            name: merchants,
            description: "List active merchant IDs and expense categories.",
            args: z.strictObject({}),
            result: catalog,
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
        (write
          ? " Requires browser approval. Use a new UUID per intent and reuse it on retry."
          : ""),
      inputSchema: z.toJSONSchema(t.args),
      outputSchema: z.toJSONSchema(t.result),
      annotations: {
        readOnlyHint: !write,
        openWorldHint: false,
        idempotentHint: true,
        destructiveHint: [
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
type Args = z.infer<(typeof changes)[number]["args"]>;
const format = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    n / 100,
  );
async function plan(q: Query, g: Grant, a: Args) {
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
  const member = (id: string) => members.find((m) => m.id === id)?.name ?? id;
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
    requireValue(view.locked, "PRECONDITION_FAILED");
    const mine = transfers.filter((t) => t.from === me);
    const transfer = mine.find((t) => t.to === a.toMemberId && !t.paid);
    requireValue(transfer, "FORBIDDEN");
    const due = outstanding(transfer),
      ids = a.expenseIds ?? [];
    title = "Record payment";
    details.push(
      format(a.amountPaise) + " paid to " + member(a.toMemberId),
      "Pending after payment · " + format(Math.max(0, due - a.amountPaise)),
    );
    if (a.amountPaise > due)
      details.push("Credit for later months · " + format(a.amountPaise - due));
    if (ids.length) {
      const selected = splitBreakdown(expenses, me).filter(
        (r) => r.due > 0 && ids.includes(r.expense.id),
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
      members.filter((m) => m.start <= d && (!m.end || m.end >= d));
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
            r.status,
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
      const eligible = active(a.date);
      requireValue(
        eligible.some((m) => m.id === me) && fixed(kind) !== !!a.participantIds,
      );
      const participants = (
        a.participantIds ??
        eligible.filter((m) => m.role === "OWNER").map((m) => m.id)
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
      title = "Add expense";
      const showShares = (shares: Record<string, number>) =>
        Object.keys(shares)
          .sort()
          .map((id) => member(id) + " · " + format(shares[id]));
      if ("expenseId" in a) {
        const old = expenses.find((e) => e.id === a.expenseId);
        requireValue(old && old.payer === me, "FORBIDDEN");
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
        ...showShares(equal(a.amountPaise, participants)),
      );
      action = {
        ...base,
        action: "expense",
        merchant: { id: a.merchantId },
        title: a.title,
        date: a.date,
        kind,
        participants,
        amount: a.amountPaise,
      };
    }
  }
  return { title, details, action, me };
}
type Row = Record<string, any>;
function summary(row: Row) {
  const status =
    row.status === "PENDING" && row.expired ? "EXPIRED" : row.status;
  return result.parse({
    changeId: row.id,
    status,
    expiresAt: new Date(row.expires).toISOString(),
    ...(status === "PENDING"
      ? {
          reviewUrl:
            "https://hissanest-dev.vercel.app/connected-apps?review=" + row.id,
        }
      : {}),
    ...(row.receipt ? { receipt: row.receipt } : {}),
  });
}
export async function requestChange(
  q: Query,
  g: Grant,
  name: string,
  input: unknown,
) {
  const tool = available(g).find((t) => t.name === name);
  requireValue(tool, "FORBIDDEN");
  const parsed = tool.args.safeParse(input);
  requireValue(parsed.success);
  if (name === merchants)
    return catalog.parse(
      await nestAction(q, g.account, { action: "listMerchants" }),
    );
  if ("changeId" in parsed.data) {
    const [row] = await q(
      "SELECT *,expires<=now() AS expired FROM mcp_change WHERE grant_id=$1 AND id=$2",
      [g.id, parsed.data.changeId],
    );
    requireValue(
      row && available(g).some((t) => t.name === row.tool),
      "NOT_FOUND",
    );
    return summary(row);
  }
  requireValue("stayId" in parsed.data);
  const a = parsed.data as Args;
  const [prior] = await q(
    "SELECT *,expires<=now() AS expired FROM mcp_change WHERE grant_id=$1 AND intent=$2",
    [g.id, a.idempotencyKey],
  );
  if (prior) {
    requireValue(
      prior.tool === name && isDeepStrictEqual(prior.args, a),
      "KEY_CONFLICT",
    );
    return summary(prior);
  }
  const effects = await plan(q, g, a);
  const [row] = await q(
    `INSERT INTO mcp_change(grant_id,intent,tool,args,effects,expires)
 SELECT id,$2,$3,$4,$5,least(expires,now()+interval '10 minutes') FROM mcp_grant WHERE id=$1 AND expires>now()
 ON CONFLICT(grant_id,intent) DO NOTHING RETURNING *`,
    [g.id, a.idempotencyKey, name, JSON.stringify(a), JSON.stringify(effects)],
  );
  requireValue(row, "UNAVAILABLE");
  return summary(row);
}

export async function reviewChange(
  q: Query,
  account: string,
  resource: string,
  id: string,
  decision: "review" | "approve" | "reject",
) {
  const [row] = await q(
    `SELECT c.*,c.expires<=now() AS expired,g.scopes,g.stays FROM mcp_change c JOIN mcp_grant g ON g.id=c.grant_id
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
  if (summary(row).status !== "PENDING") return summary(row);
  if (decision === "review")
    return {
      ...summary(row),
      title: row.effects.title,
      details: row.effects.details,
    };
  let status = "REJECTED",
    receipt = null;
  if (decision === "approve") {
    const a = tool.args.parse(row.args);
    await q('SELECT id FROM "Stay" WHERE id=$1 FOR UPDATE', [a.stayId]);
    let current;
    try {
      current = await plan(q, g, a);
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
      await nestAction(q, account, current.action, target);
      status = "APPLIED";
      receipt = {
        action: row.tool,
        revision: a.revision + 1,
        appliedAt: new Date().toISOString(),
        expenseId: target?.id,
      };
    }
  }
  const [saved] = await q(
    "UPDATE mcp_change SET status=$2,receipt=$3 WHERE id=$1 AND expires>clock_timestamp() RETURNING *",
    [id, status, receipt ? JSON.stringify(receipt) : null],
  );
  requireValue(saved, "EXPIRED");
  return summary(saved);
}
