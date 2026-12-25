import {
  changeTools,
  requestChange,
  ToolError,
  type Grant,
} from "./changes.ts";
export { ToolError } from "./changes.ts";
import { outstanding, estimatePayments } from "../domain/settlements.ts";
import { z } from "zod";
import { createHash } from "node:crypto";
import {
  balances,
  fixed,
  equal,
  categories,
  indiaToday,
  lastDay,
  type Expense,
} from "../domain/ledger.ts";
import { responses, merchantResult } from "../contracts/nest.ts";
import { nestAction } from "./service.ts";
import type { Query } from "./db.ts";
const id = z.uuid(),
  date = z.iso.date().regex(/^20/),
  money = z.int(),
  kind = z.enum(Object.keys(categories) as (keyof typeof categories)[]);
const month = { stayId: id, month: date.refine((x) => x.endsWith("-01")) };
const paging = {
  limit: z.int().min(1).max(100).optional(),
  cursor: z.string().max(128).optional(),
};
const next = { nextCursor: z.string().nullable() };
const object = z.strictObject;
const shares = z.record(id, money);
const expense = object({
  merchant: merchantResult.optional(),
  expenseId: id,
  title: z.string(),
  date,
  kind,
  payerId: id,
  amountPaise: money,
  shares,
});
const stays = "stays:read",
  ledger = "ledger:read",
  availability = "availability:read";
export const scopes = [stays, ledger, availability];
function tool(
  name: string,
  description: string,
  permissions: string[],
  input: z.ZodRawShape,
  output: z.ZodRawShape,
) {
  const args = object(input),
    result = object(
      name === "list_stays" || name === "list_merchants"
        ? output
        : { ...month, revision: z.int(), locked: z.boolean(), ...output },
    );
  return {
    permissions,
    args,
    result,
    definition: {
      name,
      description,
      inputSchema: z.toJSONSchema(args),
      outputSchema: z.toJSONSchema(result),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
  };
}
const tools = [
  // Internal catalogue scope. External OAuth discovery keeps its existing policy.
  tool(
    "list_merchants",
    "List active merchants, services and expense categories",
    ["merchants:read"],
    {},
    responses.listMerchants.shape,
  ),
  tool(
    "list_stays",
    "List authorized Nests and your member IDs",
    [stays],
    paging,
    {
      ...next,
      stays: z.array(
        object({
          stayId: id,
          myMemberId: id,
          name: z.string(),
          locality: z.string().nullable(),
          isAdmin: z.boolean(),
        }),
      ),
    },
  ),
  tool(
    "list_housemates",
    "Residents and membership periods in this month",
    [stays],
    { ...month, ...paging },
    {
      ...next,
      members: z.array(
        object({
          memberId: id,
          name: z.string(),
          role: z.enum(["ADMIN", "MEMBER", "GUEST"]),
          start: date,
          end: date.nullable(),
          linked: z.boolean().optional(),
        }),
      ),
    },
  ),
  tool(
    "get_my_availability",
    "Your day-level availability",
    [availability],
    month,
    {
      days: z.array(
        object({
          date,
          status: z.enum(["HOME", "AWAY", "UNKNOWN", "OUTSIDE"]),
        }),
      ),
    },
  ),
  tool(
    "get_availability_summary",
    "Counts only for each resident",
    [availability],
    { ...month, ...paging },
    {
      ...next,
      members: z.array(
        object({
          memberId: id,
          homeCount: z.int(),
          awayCount: z.int(),
          unknownCount: z.int(),
        }),
      ),
    },
  ),
  tool(
    "get_month_summary",
    "Monthly totals in INR paise. Positive net receives.",
    [ledger],
    month,
    {
      expenseCount: z.int(),
      totalPaise: money,
      totalsByKind: z.record(z.string(), money),
      myNetPaise: money,
      myOutstandingPaise: money.nullable(),
    },
  ),
  tool(
    "list_expenses",
    "Approved expenses with shares in paise",
    [ledger],
    {
      ...month,
      ...paging,
      kind: kind.optional(),
      payerMemberId: id.optional(),
      merchantId: z.string().max(64).optional(),
    },
    { ...next, expenses: z.array(expense) },
  ),
  tool(
    "get_expense",
    "Read one expense and your removal permission",
    [ledger],
    { ...month, expenseId: id },
    { expense, canRemove: z.boolean() },
  ),
  tool(
    "get_balances",
    "Before settlements in paise. Positive receives, negative owes.",
    [ledger],
    month,
    {
      balances: z.array(
        object({
          memberId: id,
          paidPaise: money,
          sharePaise: money,
          netPaise: money,
        }),
      ),
    },
  ),
  tool(
    "list_settlements",
    "Estimated or finalized transfers, in paise",
    [ledger],
    month,
    {
      reversiblePayments: z
        .array(
          object({
            paymentId: id,
            toMemberId: id,
            amountPaise: money,
            at: z.string(),
          }),
        )
        .optional(),
      phase: z.enum(["FINALIZED", "ESTIMATED"]),
      transfers: z.array(
        object({
          fromMemberId: id,
          toMemberId: id,
          amountPaise: money,
          paid: z.boolean(),
          pendingPaise: money,
        }),
      ),
    },
  ),
  tool(
    "preview_expense_split",
    "Preview only. Omit participants for RENT, ELECTRICITY, WIFI, MAID, COOK and SOCIETY_MAINTENANCE. Specify them for all other types.",
    [stays, ledger],
    {
      ...month,
      title: z.string().trim().min(1).max(80),
      kind,
      date,
      amountPaise: z.int().positive().max(100000000),
      participantIds: z.array(id).min(1).max(100).optional(),
    },
    {
      payerId: id,
      amountPaise: money,
      shares,
      rule: z.enum(["OWNERS_EQUAL", "MANUAL"]),
      canAdd: z.boolean(),
    },
  ),
];

const fail = (code = "INVALID_INPUT"): never => {
  throw new ToolError(code);
};

export async function execute(
  q: Query,
  g: Grant,
  name: string,
  input: unknown,
  writes = false,
) {
  const allowed = tools.filter((t) =>
    t.permissions.every((x) => g.scopes.includes(x)),
  );
  if (name === "tools/list")
    return {
      tools: [
        ...allowed.map((t) => t.definition),
        ...(writes ? changeTools(g) : []),
      ],
    };
  const t = allowed.find((x) => x.definition.name === name);
  if (!t && writes) return requestChange(q, g, name, input);
  if (!t) throw new ToolError("FORBIDDEN");
  const parsed = t.args.safeParse(input);
  if (!parsed.success) throw new ToolError("INVALID_INPUT");
  if (name === "list_merchants")
    return t.result.parse(
      await nestAction(q, g.account, { action: "listMerchants" }),
    );
  const a = parsed.data as Record<string, any>;
  function page<T>(rows: T[]) {
    const key = createHash("sha256")
      .update(JSON.stringify([g.id, name, { ...a, cursor: undefined }, rows]))
      .digest("base64url");
    const offset = a.cursor === undefined ? 0 : Number(a.cursor.split(".")[1]);
    if (
      a.cursor !== undefined &&
      (!Number.isSafeInteger(offset) ||
        offset < 1 ||
        a.cursor !== key + "." + offset)
    )
      fail("STALE_CURSOR");
    const end = offset + (a.limit ?? 25);
    return {
      items: rows.slice(offset, end),
      nextCursor: end < rows.length ? key + "." + end : null,
    };
  }
  const accessible = responses.list
    .parse(await nestAction(q, g.account, { action: "list" }))
    .filter((s) => g.stays.includes(s.id));
  if (name === "list_stays") {
    const { items, nextCursor } = page(
      accessible.sort((a, b) => a.id.localeCompare(b.id)),
    );
    return t.result.parse({
      stays: items.map(({ id, me, ...rest }) => ({
        ...rest,
        stayId: id,
        myMemberId: me,
      })),
      nextCursor,
    });
  }
  const { stayId, month } = a;
  const me = accessible.find((s) => s.id === stayId)?.me ?? fail("NOT_FOUND");
  const {
    locked,
    revision,
    expenses,
    members,
    transfers,
    credits,
    personalEstimate,
    splitParticipants,
  } = responses.read.parse(
    await nestAction(q, g.account, { action: "read", stay: stayId, month }),
  );
  const guest = members.find((m) => m.id === me)?.role === "GUEST";
  const result = (out: object) =>
    t.result.parse({ stayId, month, locked, revision, ...out });
  const end = lastDay(month);
  const roster = members
    .filter((m) => m.start <= end && (!m.end || m.end >= month))
    .sort((a, b) => a.id.localeCompare(b.id) || a.start.localeCompare(b.start));
  const splitRoster =
    splitParticipants?.sort(
      (a, b) => a.id.localeCompare(b.id) || a.start.localeCompare(b.start),
    ) ?? roster;
  const active = (d: string) =>
    roster.filter((m) => m.start <= d && (!m.end || m.end >= d));
  const days = Array.from(
    { length: Number(end.slice(-2)) },
    (_, i) => month.slice(0, 8) + String(i + 1).padStart(2, "0"),
  );
  const people = [...new Map(roster.map((m) => [m.id, m])).values()];
  function calendar(memberId: string) {
    const m = people.find((x) => x.id === memberId);
    const marks = new Set(m?.dates?.split(","));
    return days.map((date, i) => ({
      date,
      status: !active(date).some((x) => x.id === memberId)
        ? "OUTSIDE"
        : marks.has(i + 1 + "H")
          ? "HOME"
          : marks.has(i + 1 + "A")
            ? "AWAY"
            : "UNKNOWN",
    }));
  }
  const wire = ({ id, payer, amount, ...other }: Expense) => ({
    ...other,
    expenseId: id,
    payerId: payer,
    amountPaise: amount,
  });
  const net = balances(expenses);
  switch (name) {
    case "list_housemates": {
      const { items, nextCursor } = page(
        splitRoster.map((m) => ({
          ...m,
          linked: "linked" in m ? m.linked : undefined,
        })),
      );
      return result({
        members: items.map(({ name, id, role, start, end, linked }) => ({
          name,
          memberId: id,
          role,
          start,
          end,
          linked,
        })),
        nextCursor,
      });
    }
    case "get_my_availability":
      return result({ days: calendar(me) });
    case "get_availability_summary": {
      const { items, nextCursor } = page(people);
      return result({
        nextCursor,
        members: items.map((m) => {
          const c = calendar(m.id);
          const homeCount =
              m.home ?? c.filter((x) => x.status === "HOME").length,
            awayCount = m.away ?? c.filter((x) => x.status === "AWAY").length;
          return {
            memberId: m.id,
            homeCount,
            awayCount,
            unknownCount:
              c.filter((x) => x.status !== "OUTSIDE").length -
              homeCount -
              awayCount,
          };
        }),
      });
    }
    case "list_expenses": {
      const { items, nextCursor } = page(
        expenses.filter(
          (e) =>
            (!a.kind || e.kind === a.kind) &&
            (a.merchantId === undefined || e.merchant?.id === a.merchantId) &&
            (!a.payerMemberId || e.payer === a.payerMemberId),
        ),
      );
      return result({ expenses: items.map(wire), nextCursor });
    }
    case "get_expense": {
      const e = expenses.find((e) => e.id === a.expenseId) ?? fail("NOT_FOUND");
      return result({
        expense: wire(e),
        canRemove: !locked && e.payer === me,
      });
    }
    case "get_month_summary": {
      const totalsByKind: Record<string, number> = {};
      for (const e of expenses)
        totalsByKind[e.kind] = (totalsByKind[e.kind] ?? 0) + e.amount;
      return result({
        expenseCount: expenses.length,
        totalPaise: expenses.reduce((s, e) => s + e.amount, 0),
        totalsByKind,
        myNetPaise: net.get(me) ?? 0,
        myOutstandingPaise: locked
          ? transfers.reduce(
              (s, x) => s + (x.from === me ? outstanding(x) : 0),
              0,
            )
          : null,
      });
    }
    case "get_balances":
      return result({
        balances: (guest
          ? [me]
          : [...new Set([...people.map((m) => m.id), ...net.keys()])]
        ).map((memberId) => {
          const paidPaise = expenses.reduce(
              (s, e) => s + (e.payer === memberId ? e.amount : 0),
              0,
            ),
            netPaise = net.get(memberId) ?? 0;
          return {
            memberId,
            paidPaise,
            netPaise,
            sharePaise: paidPaise - netPaise,
          };
        }),
      });
    case "list_settlements":
      return result({
        ...(locked && g.scopes.includes("settlements:undo")
          ? {
              reversiblePayments: await q(
                `SELECT id AS "paymentId","creditorId" AS "toMemberId",("appliedPaise"+surplus)::float8 AS "amountPaise",to_char(at,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at FROM "Settlement" WHERE "stayId"=$1 AND month=$2 AND "debtorId"=$3 AND origin IS NULL AND surplus=remaining AND EXISTS (SELECT 1 FROM "StayMember" m WHERE m."stayId"=$1 AND m.id="Settlement"."creditorId" AND m."accountId" IS NOT NULL) ORDER BY at,id`,
                [stayId, month, me],
              ),
            }
          : {}),
        phase: locked ? "FINALIZED" : "ESTIMATED",
        transfers: (locked
          ? transfers
          : (personalEstimate ?? estimatePayments(net, credits))
        ).map((t) => ({
          fromMemberId: t.from,
          toMemberId: t.to,
          amountPaise: t.amount,
          paid: t.paid,
          pendingPaise: outstanding(t),
        })),
      });
    case "preview_expense_split": {
      const eligible = splitRoster.filter(
          (m) => m.start <= a.date && (!m.end || m.end >= a.date),
        ),
        owners = fixed(a.kind);
      if (
        a.date < month ||
        a.date > end ||
        a.date > indiaToday() ||
        !eligible.some((m) => m.id === me) ||
        owners === !!a.participantIds
      )
        fail();
      const ids: string[] = owners
        ? eligible.filter((m) => m.role !== "GUEST").map((m) => m.id)
        : a.participantIds;
      if (
        !ids.length ||
        ids.length > 100 ||
        ids.length > a.amountPaise ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => !eligible.some((m) => m.id === id))
      )
        fail();
      return result({
        canAdd: !locked,
        payerId: me,
        amountPaise: a.amountPaise,
        shares: equal(a.amountPaise, ids),
        rule: owners ? "OWNERS_EQUAL" : "MANUAL",
      });
    }
    default:
      return fail();
  }
}
