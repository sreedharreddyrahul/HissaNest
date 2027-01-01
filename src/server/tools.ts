import { outstandingMonths } from "./settlements.ts";
import { allocate } from "../domain/splits.ts";
import { splitInput } from "../contracts/split.ts";
import { residentReads, readResident, canReadAlerts } from "./mcp-resident.ts";
import { monthInput, monthHint, invalidInput } from "./mcp-input.ts";
import {
  changeTools,
  requestChange,
  ToolError,
  type Grant,
} from "./changes.ts";
export { ToolError } from "./changes.ts";
import { budgetStatus } from "../domain/budgets.ts";
import {
  projectionExpenses,
  spendingTrend,
  previousMonth,
  nestSpending,
  spendGroups,
} from "../domain/trends.ts";
import {
  outstanding,
  splitBreakdown,
  settlementGroups,
  shareStatus,
} from "../domain/settlements.ts";
import { z } from "zod";
import { createHash } from "node:crypto";
import {
  balances,
  fixed,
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
const month = {
  stayId: id.describe("Nest UUID returned by list_stays."),
  month: monthInput,
};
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
      residentReads.some(([n]) => n === name)
        ? { stayId: id, ...output }
        : [
              "list_stays",
              "list_merchants",
              "get_change_history",
              "get_outstanding_months",
            ].includes(name)
          ? output
          : {
              stayId: id,
              month: z.string().regex(/^20\d{2}-(?:0[1-9]|1[0-2])-01$/),
              revision: z.int(),
              locked: z.boolean(),
              ...output,
            },
    );
  return {
    permissions,
    args,
    result,
    definition: {
      name,
      description: description + ("month" in input ? " " + monthHint : ""),
      inputSchema: z.toJSONSchema(args, { io: "input" }),
      outputSchema: z.toJSONSchema(result),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
  };
}
const reports = [ledger, "reports:read"];
const scope = z.enum(["Personal", "Nest"]);
const scopedMonth = { ...month, scope };
const tools = [
  ...residentReads.map((spec) => tool(...spec)),
  tool(
    "get_budgets",
    "Effective private and eligible Nest limits and suggested amounts in paise.",
    ["budgets:read"],
    month,
    responses.getBudgets.shape,
  ),
  tool(
    "get_budget_status",
    "Monthly progress in paise. Negative remaining means overspend.",
    ["budgets:read", ledger],
    month,
    {
      budgets: z.array(
        object({
          scope,
          limitPaise: money.nullable(),
          spentPaise: money,
          remainingPaise: money.nullable(),
          percentUsed: z.number().nullable(),
          status: z.string(),
        }),
      ),
    },
  ),
  tool(
    "get_spending_trends",
    "Cumulative daily spending in paise starting at day zero. Compares previous month and projects the current month.",
    reports,
    scopedMonth,
    {
      scope,
      spentPaise: money,
      projectedPaise: money.nullable(),
      dailyCumulativePaise: z.array(money),
      previousMonthPaise: money.nullable(),
      previousDailyCumulativePaise: z.array(money).nullable(),
    },
  ),
  tool(
    "get_category_spending",
    "Category totals and percentages. Personal uses your shares. Nest counts each shared bill once.",
    reports,
    scopedMonth,
    {
      scope,
      totalPaise: money,
      categories: z.array(
        object({
          category: z.string(),
          amountPaise: money,
          percent: z.number(),
        }),
      ),
    },
  ),
  tool(
    "get_person_spending",
    "Monthly paid and share totals per person, including personal bills. Guests see only themselves.",
    reports,
    { ...month, ...paging },
    {
      ...next,
      people: z.array(
        object({ memberId: id, paidPaise: money, sharePaise: money }),
      ),
    },
  ),
  tool(
    "get_payment_history",
    "Recorded receipts, newest first. Applied amount, excess and originating credits are separate.",
    reports,
    { ...month, ...paging },
    {
      ...next,
      payments: z.array(
        object({
          fromMemberId: id,
          toMemberId: id,
          at: z.string(),
          appliedPaise: money,
          surplusPaise: money,
          creditOrigin: date.nullable(),
          expenseIds: z.array(id),
        }),
      ),
    },
  ),
  tool(
    "get_outstanding_months",
    "Months open for payment where you owe or expect payment. Totals are separate in paise.",
    reports,
    { stayId: id },
    {
      stayId: id,
      months: z.array(
        object({ month: date, owedPaise: money, receivablePaise: money }),
      ),
    },
  ),
  tool(
    "get_available_credits",
    "Unused credits from earlier months available for this month.",
    reports,
    { ...month, ...paging },
    {
      ...next,
      credits: z.array(
        object({
          fromMemberId: id,
          toMemberId: id,
          origin: date,
          remainingPaise: money,
        }),
      ),
    },
  ),
  tool(
    "get_settlement_breakdown",
    "Break down one payer's monthly balance by expense. Defaults to you. Negative amounts are advances. Individual shares are not assigned to a specific recipient.",
    reports,
    { ...month, memberId: id.optional(), ...paging },
    {
      ...next,
      memberId: id,
      netDuePaise: money,
      pendingPaise: money,
      lines: z.array(
        object({
          expenseId: id,
          title: z.string(),
          sharePaise: money,
          advancedPaise: money,
          duePaise: money,
          status: z.string(),
        }),
      ),
    },
  ),
  tool(
    "get_change_history",
    "Authorized Nest event metadata only, newest first. Pass nextBefore as before for the next page.",
    ["history:read"],
    {
      stayId: id,
      before: z
        .string()
        .regex(/^[1-9]\d{0,18}$/)
        .refine((v) => v.length < 19 || v <= "9223372036854775807")
        .optional(),
    },
    {
      stayId: id,
      nextBefore: z.string().nullable(),
      events: z.array(
        object({
          id: z.string(),
          at: z.string(),
          actor: z.string(),
          operation: z.string(),
          entity: z.string(),
        }),
      ),
    },
  ),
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
    "totalPaise includes all visible bills. nestTotalPaise counts shared bills once, excluding personal purchases, and is omitted for guests. mySharePaise is your cost. Positive net receives.",
    [ledger],
    month,
    {
      expenseCount: z.int(),
      nestTotalPaise: money.optional(),
      mySharePaise: money,
      totalPaise: money,
      totalsByKind: z.record(z.string(), money),
      myNetPaise: money,
      myOutstandingPaise: money.nullable(),
    },
  ),
  tool(
    "list_expenses",
    "Approved expenses with shares in paise. Start with stayId and month only. Omit unused filters and cursor.",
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
    "Estimated, open or historical transfers and settlement window in India, in paise",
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
      phase: z.enum(["FINALIZED", "ESTIMATED", "OPEN"]),
      method: z.enum(["DIRECT", "SIMPLIFIED"]),
      opensOn: z.iso.date(),
      methodFixed: z.boolean(),
      transfers: z.array(
        object({
          fromMemberId: id,
          toMemberId: id,
          amountPaise: money,
          paid: z.boolean(),
          pendingPaise: money,
          canRecord: z.boolean(),
        }),
      ),
    },
  ),
  tool(
    "preview_expense_split",
    "Preview only. Omit participants for WATER, PIPED_GAS, CUSTOM_BILL, RENT, ELECTRICITY, WIFI, MAID, COOK, STAFF_SALARY and SOCIETY_MAINTENANCE. Specify them for all other types.",
    [stays, ledger],
    {
      ...month,
      title: z.string().trim().min(1).max(80),
      kind,
      date,
      amountPaise: z.int().positive().max(100000000),
      split: splitInput,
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

export function allowedReads(g: Grant) {
  return tools.filter(
    (t) =>
      (t.permissions.every((x) => g.scopes.includes(x)) &&
        (!t.permissions.includes("alerts:read") || canReadAlerts(g))) ||
      (t.definition.name === "list_merchants" && g.scopes.includes(ledger)),
  );
}

export async function execute(
  q: Query,
  g: Grant,
  name: string,
  input: unknown,
  writes: false | string = false,
) {
  const allowed = allowedReads(g);
  if (name === "tools/list")
    return {
      tools: [
        ...allowed.map((t) => t.definition),
        ...(writes ? changeTools(g) : []),
      ],
    };
  const t = allowed.find((x) => x.definition.name === name);
  if (!t && writes) return requestChange(q, g, name, input, writes);
  if (!t) throw new ToolError("FORBIDDEN");
  const parsed = t.args.safeParse(input);
  if (!parsed.success) invalidInput(parsed.error);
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
        offset >= rows.length ||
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
  if (residentReads.some(([n]) => n === name))
    return t.result.parse({
      stayId,
      ...(await readResident(q, g, name, a, page)),
    });
  if (name === "get_change_history") {
    const rows = responses.history.parse(
      await nestAction(
        q,
        g.account,
        { action: "history", stay: stayId, before: a.before },
        undefined,
        true,
      ),
    );
    return t.result.parse({
      stayId,
      events: rows.map(({ id, at, actor, entity, operation }) => ({
        id,
        at,
        actor,
        entity,
        operation,
      })),
      nextBefore: rows.length === 40 ? rows.at(-1)!.id : null,
    });
  }
  if (name === "get_outstanding_months") {
    const months = await outstandingMonths(q, stayId, me);
    return t.result.parse({ stayId, months });
  }
  const {
    locked,
    revision,
    expenses,
    members,
    transfers,
    credits,
    settlementOpen,
    opensOn,
    direct,
    methodFixed,
    splitParticipants,
  } = responses.read.parse(
    await nestAction(q, g.account, { action: "read", stay: stayId, month }),
  );
  const guest = splitParticipants !== undefined;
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
    case "get_budgets":
    case "get_budget_status": {
      const limits = responses.getBudgets.parse(
        await nestAction(q, g.account, {
          action: "getBudgets",
          stay: stayId,
          month,
        }),
      );
      if (name === "get_budgets") return result(limits);
      return result({
        budgets: (["Personal", "Nest"] as const).flatMap((scope) => {
          const config = limits[scope];
          if (!config) return [];
          const limit = config.limitPaise;
          const spent = projectionExpenses(expenses, scope, me).reduce(
            (n, e) => n + e.amount,
            0,
          );
          return [
            {
              scope,
              limitPaise: limit,
              spentPaise: spent,
              remainingPaise: limit === null ? null : limit - spent,
              percentUsed: limit
                ? Math.round((spent * 10000) / limit) / 100
                : null,
              status: limit ? budgetStatus(spent, limit) : "No limit",
            },
          ];
        }),
      });
    }
    case "get_spending_trends":
    case "get_category_spending": {
      const scope = a.scope;
      if (guest && scope === "Nest") fail("FORBIDDEN");
      const current = projectionExpenses(expenses, scope, me);
      if (name === "get_category_spending") {
        const totalPaise = current.reduce((sum, e) => sum + e.amount, 0);
        return result({
          scope,
          totalPaise,
          categories: spendGroups(current, "category").map(
            ({ key, amount }) => ({
              category: key,
              amountPaise: amount,
              percent: Math.round((amount * 10000) / totalPaise) / 100,
            }),
          ),
        });
      }
      const key = month.slice(0, 7);
      const prior =
        key === "2000-01"
          ? null
          : responses.read.parse(
              await nestAction(q, g.account, {
                action: "read",
                stay: stayId,
                month: previousMonth(key) + "-01",
              }),
            );
      const trend = spendingTrend(
        key,
        indiaToday(),
        current,
        prior ? projectionExpenses(prior.expenses, scope, me) : null,
      );
      return result({
        scope,
        spentPaise: trend.spent,
        projectedPaise: trend.forecast,
        dailyCumulativePaise: trend.actual.slice(0, trend.elapsed + 1),
        previousMonthPaise: prior ? trend.previous.at(-1) : null,
        previousDailyCumulativePaise: prior ? trend.previous : null,
      });
    }
    case "get_person_spending": {
      const { items, nextCursor } = page(
        (guest
          ? [me]
          : [...new Set([...people.map((p) => p.id), ...net.keys()])]
        ).map((memberId) => ({
          memberId,
          paidPaise: expenses.reduce(
            (s, e) => s + (e.payer === memberId ? e.amount : 0),
            0,
          ),
          sharePaise: expenses.reduce(
            (s, e) => s + (e.shares[memberId] ?? 0),
            0,
          ),
        })),
      );
      return result({ people: items, nextCursor });
    }
    case "get_payment_history": {
      const { items, nextCursor } = page(
        transfers
          .flatMap((t) =>
            t.receipts.map((r) => ({
              fromMemberId: t.from,
              toMemberId: t.to,
              at: r.at,
              appliedPaise: r.amount,
              surplusPaise: r.surplus,
              creditOrigin: r.origin,
              expenseIds: r.expenses,
            })),
          )
          .sort((a, b) => b.at.localeCompare(a.at)),
      );
      return result({ payments: items, nextCursor });
    }
    case "get_available_credits": {
      const { items, nextCursor } = page(
        (credits ?? [])
          .map((c) => ({
            fromMemberId: c.from,
            toMemberId: c.to,
            origin: c.origin,
            remainingPaise: c.amount,
          }))
          .sort(
            (a, b) =>
              a.origin.localeCompare(b.origin) ||
              a.fromMemberId.localeCompare(b.fromMemberId) ||
              a.toMemberId.localeCompare(b.toMemberId) ||
              a.remainingPaise - b.remainingPaise,
          ),
      );
      return result({ credits: items, nextCursor });
    }
    case "get_settlement_breakdown": {
      const memberId = a.memberId ?? me;
      if (guest && memberId !== me) fail("FORBIDDEN");
      if (
        memberId !== me &&
        !net.has(memberId) &&
        !people.some((m) => m.id === memberId)
      )
        fail("NOT_FOUND");
      const group = settlementGroups(transfers).find(
        (g) => g.from === memberId,
      );
      const lines = splitBreakdown(expenses, memberId).map(
        ({ expense, share, advance, due }) => ({
          expenseId: expense.id,
          title: expense.title,
          sharePaise: share,
          advancedPaise: advance,
          duePaise: due,
          status:
            due < 0
              ? "Advance"
              : settlementOpen
                ? shareStatus(group, expense.id)
                : "Estimated",
        }),
      );
      const { items, nextCursor } = page(lines);
      return result({
        memberId,
        netDuePaise: lines.reduce((s, r) => s + r.duePaise, 0),
        pendingPaise: group?.pending ?? 0,
        lines: items,
        nextCursor,
      });
    }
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
        ...(!guest && { nestTotalPaise: nestSpending(expenses).total }),
        mySharePaise: expenses.reduce((s, e) => s + (e.shares[me] ?? 0), 0),
        totalPaise: expenses.reduce((s, e) => s + e.amount, 0),
        totalsByKind,
        myNetPaise: net.get(me) ?? 0,
        myOutstandingPaise: settlementOpen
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
        ...(settlementOpen && g.scopes.includes("settlements:undo")
          ? {
              reversiblePayments: await q(
                `SELECT id AS "paymentId","creditorId" AS "toMemberId",("appliedPaise"+surplus)::float8 AS "amountPaise",to_char(at,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at FROM "Settlement" WHERE "stayId"=$1 AND month=$2 AND "debtorId"=$3 AND origin IS NULL AND surplus=remaining AND EXISTS (SELECT 1 FROM "StayMember" m WHERE m."stayId"=$1 AND m.id="Settlement"."creditorId" AND m."accountId" IS NOT NULL) ORDER BY at,id`,
                [stayId, month, me],
              ),
            }
          : {}),
        phase: locked ? "FINALIZED" : settlementOpen ? "OPEN" : "ESTIMATED",
        method: direct ? "DIRECT" : "SIMPLIFIED",
        opensOn,
        methodFixed,
        transfers: transfers.map((t) => ({
          fromMemberId: t.from,
          toMemberId: t.to,
          amountPaise: t.amount,
          paid: t.paid,
          pendingPaise: outstanding(t),
          canRecord:
            settlementOpen && t.from === me && !t.paid && t.recipientReady,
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
      const allocation = allocate(a.amountPaise, ids, a.split);
      if (allocation.error) fail();
      return result({
        canAdd: !locked,
        payerId: me,
        amountPaise: a.amountPaise,
        shares: allocation.shares,
        rule: owners && !a.split ? "OWNERS_EQUAL" : "MANUAL",
      });
    }
    default:
      return fail();
  }
}
