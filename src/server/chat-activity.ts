import type { TraceRow } from "../contracts/chat.ts";
import { categories, type Kind } from "../domain/ledger.ts";

const currency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
const money = (n: number) => currency.format(n / 100);
const category = (kind: Kind) => categories[kind] ?? "Other";
const month = new Intl.DateTimeFormat("en-IN", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

// Called only for accepted MCP inputs and schema-checked results. Project fields
// individually so adding a field to a tool never publishes it to the trace.
export function activityRows(
  name: string,
  args: Record<string, any>,
  result: Record<string, any>,
  names: ReadonlyMap<string, string>,
) {
  const input: TraceRow[] = [],
    output: TraceRow[] = [];
  const who = (id: string) => names.get(id) ?? "Housemate";
  if (args.month) input.push(["Month", month.format(new Date(args.month))]);
  if (args.date) input.push(["Date", args.date]);
  if (args.merchantId) input.push(["Merchant", args.merchantId]);
  if (args.kind) input.push(["Category", category(args.kind)]);
  if (args.title) input.push(["Bill", args.title]);
  if (args.amountPaise) input.push(["Amount", money(args.amountPaise)]);
  if (args.payerMemberId) input.push(["Paid by", who(args.payerMemberId)]);
  if (args.toMemberId) input.push(["Paid to", who(args.toMemberId)]);
  if (args.participantIds)
    input.push(["Split with", args.participantIds.map(who).join(", ")]);
  if (args.expenseIds)
    input.push(["Selected bills", String(args.expenseIds.length)]);
  if (args.limit) input.push(["Page size", String(args.limit)]);
  if (args.cursor) input.push(["Page", "Next"]);
  for (const r of args.ranges ?? [])
    input.push([
      r.start === r.end ? r.start : r.start + " – " + r.end,
      r.status,
    ]);
  if (!input.length)
    input.push([
      "Scope",
      name === "list_merchants" ? "Active catalogue" : "Current Nest",
    ]);
  function split(shares: Record<string, number>) {
    for (const [id, n] of Object.entries(shares))
      output.push([who(id), money(n)]);
  }
  switch (name) {
    case "get_month_summary":
      output.push(
        ["Bills", String(result.expenseCount)],
        ["Total", money(result.totalPaise)],
        ["Your net", money(result.myNetPaise)],
        [
          "Outstanding",
          result.myOutstandingPaise == null
            ? "Month open"
            : money(result.myOutstandingPaise),
        ],
      );
      for (const [k, v] of Object.entries(
        result.totalsByKind as Record<Kind, number>,
      ))
        output.push([category(k as Kind), money(v)]);
      break;
    case "list_stays":
      for (const s of result.stays) output.push(["Nest", s.name]);
      break;
    case "list_merchants":
      for (const m of result.merchants)
        output.push([m.name, category(m.suggestedKind)]);
      break;
    case "list_housemates":
      for (const m of result.members)
        output.push([m.name, m.role === "OWNER" ? "Owner" : "Member"]);
      break;
    case "get_balances":
      for (const m of result.balances) {
        const person = who(m.memberId);
        output.push(
          [person + " · Paid", money(m.paidPaise)],
          [person + " · Share", money(m.sharePaise)],
          [person + " · Net", money(m.netPaise)],
        );
      }
      break;
    case "get_my_availability":
      for (const d of result.days) output.push([d.date, d.status]);
      break;
    case "get_availability_summary":
      for (const m of result.members)
        output.push([
          who(m.memberId),
          m.homeCount +
            " home · " +
            m.awayCount +
            " away · " +
            m.unknownCount +
            " unknown",
        ]);
      break;
    case "list_expenses":
      for (const e of result.expenses)
        output.push([e.date + " · " + e.title, money(e.amountPaise)]);
      break;
    case "get_expense": {
      const e = result.expense;
      output.push(
        [e.title, money(e.amountPaise)],
        ["Date", e.date],
        ["Paid by", who(e.payerId)],
      );
      split(e.shares);
      break;
    }
    case "preview_expense_split":
      output.push(
        ["Total", money(result.amountPaise)],
        ["Can add", result.canAdd ? "Yes" : "No"],
      );
      split(result.shares);
      break;
    case "list_settlements":
      output.push([
        "Month",
        result.phase === "FINALIZED" ? "Finalized" : "Estimate",
      ]);
      for (const t of result.transfers)
        output.push([
          who(t.fromMemberId) + " → " + who(t.toMemberId),
          money(t.pendingPaise) + " pending of " + money(t.amountPaise),
        ]);
      if (!result.transfers.length) output.push(["Transfers", "None"]);
      break;
    default:
      if (name.startsWith("request_"))
        output.push([
          "Proposal",
          result.status === "PENDING" ? "Ready for review" : result.status,
        ]);
  }
  if (!output.length) output.push(["Results", "None"]);
  if (output.length > 100)
    output.splice(100, output.length - 100, [
      "More rows",
      String(output.length - 100),
    ]);
  if (result.nextCursor) output.push(["Page", "More results available"]);
  return { input, output };
}
