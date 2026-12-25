import { MerchantIcon, tagKey, type Tag } from "./merchants.tsx";
import { Card } from "./ui.tsx";
import { useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { type Expense, type Kind } from "../domain/ledger.ts";
import { spendGroups } from "../domain/trends.ts";
import { displayDate } from "../shared/dates.ts";
import { money } from "./money.ts";

const colors = [
  "var(--color-brand)",
  "#b8a5ff",
  "#402693",
  "#9475f4",
  "#70419d",
  "#d4bcf8",
  "#5057b8",
  "#aa61cf",
  "#7264a0",
  "#e4abdf",
  "#484272",
  "#969af1",
  "#8d4bb0",
  "#dfcdff",
  "#5852db",
  "#ba88e6",
  "#65568d",
];

export function CategoryDonut({
  expenses,
  scope,
  select,
  filtered,
}: {
  expenses: Expense[];
  scope: string;
  select: (kind?: Kind) => void;
  filtered: boolean;
}) {
  const rows = spendGroups(expenses, "category");
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  const [active, setActive] = useState<string>();
  const touch = useRef(false);
  const current = rows.findIndex((row) => row.key === active);
  const selected = rows[current];
  // Keep the tooltip on the opposite edge so it never hides a tiny slice.
  const midpoint = selected
    ? (rows.slice(0, current).reduce((sum, row) => sum + row.amount, 0) +
        selected.amount / 2) /
      total
    : 0;
  const showAbove = midpoint > 0.25 && midpoint < 0.75;
  function percentage(amount: number) {
    const pct = (100 * amount) / total;
    return (pct < 0.1 ? "<0.1" : Number(pct.toFixed(1))) + "%";
  }
  function filter(index: number) {
    setActive(undefined);
    select(filtered ? undefined : rows[index].rows[0].expense.kind);
  }
  let offset = 0;
  return (
    <Card
      className="shrink-0 tabular-nums desktop:py-[clamp(14px,10dvh-58px,24px)] [&>p]:my-6"
      aria-label="Spending by category"
    >
      <h2>By category</h2>
      <small className="mt-1">{scope}</small>
      {total ? (
        <div className="relative grid place-items-center aspect-square mx-auto mt-5 w-[min(80%,228px)] @container desktop:mt-[clamp(12px,10dvh-60px,24px)] desktop:w-[min(85%,clamp(178px,50dvh-175px,250px))]">
          <svg
            viewBox="0 0 200 200"
            className="absolute inset-0 size-full overflow-visible"
            role="group"
            aria-label="Expense categories"
            onKeyDown={(e) => {
              if (e.key === "Escape") setActive(undefined);
            }}
          >
            {rows.map(({ key, amount }, i) => {
              const start = offset;
              offset += amount;
              const label =
                key + " · " + money(amount) + " · " + percentage(amount);
              return (
                <circle
                  key={key}
                  cx="100"
                  cy="100"
                  r="82.5"
                  fill="none"
                  stroke={colors[i % colors.length]}
                  strokeWidth={current === i ? 40 : 35}
                  transform="rotate(-90 100 100)"
                  pathLength="100"
                  strokeDasharray={(100 * amount) / total + " 100"}
                  strokeDashoffset={(-100 * start) / total}
                  className="cursor-pointer motion-safe:transition-opacity focus-visible:[stroke-width:40] focus-visible:outline-none"
                  opacity={selected && current !== i ? 0.4 : 1}
                  role="button"
                  tabIndex={0}
                  aria-label={
                    label +
                    " · " +
                    (filtered ? "Clear category filter" : "Filter expenses")
                  }
                  onPointerDown={(e) => {
                    touch.current = e.pointerType !== "mouse";
                    if (touch.current) e.preventDefault();
                  }}
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse") setActive(key);
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType === "mouse") setActive(undefined);
                  }}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(":focus-visible"))
                      setActive(key);
                  }}
                  onBlur={() => setActive(undefined)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      filter(i);
                    }
                  }}
                  onClick={(e) => {
                    if (touch.current && e.detail > 0 && current !== i)
                      setActive(key);
                    else filter(i);
                  }}
                />
              );
            })}
          </svg>
          <div className="pointer-events-none relative grid w-[60%] text-center gap-1">
            <strong className="tracking-tight wrap-anywhere text-[clamp(13px,8.8cqi,21px)]">
              {money(total)}
            </strong>
            <small className="leading-tight">Total</small>
          </div>
          <div
            aria-live="polite"
            aria-atomic="true"
            className={`pointer-events-none absolute left-1/2 -translate-x-1/2 w-max max-w-[122%] rounded-control bg-ink px-3 py-2 text-caption text-white shadow-float empty:hidden ${showAbove ? "-top-2" : "-bottom-2"}`}
          >
            {selected && (
              <>
                <div className="flex items-center gap-1.5 font-medium">
                  <span
                    className="size-2.5 shrink-0 rounded-full ring-1 ring-white/60"
                    style={{ backgroundColor: colors[current % colors.length] }}
                  />
                  {selected.key}
                </div>
                <div className="mt-0.5 flex justify-between gap-3">
                  <strong>{money(selected.amount)}</strong>
                  <span className="text-violet-200">
                    {percentage(selected.amount)}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        <p>No spending in this view.</p>
      )}
    </Card>
  );
}

// Keep alternatives available while a merchant filter is active.
export function MerchantBreakdown({
  expenses,
  shareOf,
  selected,
  select,
}: {
  expenses: Expense[];
  shareOf?: string;
  selected: Tag;
  select: (tag: Tag) => void;
}) {
  const groups = new Map<
    string,
    { tag: NonNullable<Tag>; amount: number; count: number }
  >();
  for (const expense of expenses) {
    if (!expense.merchant) continue;
    const key = tagKey(expense.merchant);
    const item = groups.get(key) ?? {
      tag: expense.merchant,
      amount: 0,
      count: 0,
    };
    item.amount += shareOf ? (expense.shares[shareOf] ?? 0) : expense.amount;
    item.count++;
    groups.set(key, item);
  }
  if (!groups.size) return null;
  const ordered = [...groups].sort(
    ([, a], [, b]) =>
      b.amount - a.amount || a.tag.name.localeCompare(b.tag.name),
  );
  return (
    <Card
      className="hidden desktop:flex flex-1 min-h-0 flex-col tabular-nums desktop:py-[clamp(14px,10dvh-58px,24px)]"
      aria-label="By merchant"
    >
      <h2>By merchant</h2>
      <div
        className="expense-scroll mt-2 min-h-0 overflow-y-auto"
        tabIndex={0}
        role="group"
        aria-label="Filter expenses by merchant"
      >
        {ordered.map(([key, { tag, count, amount }]) => {
          const active = key === tagKey(selected);
          return (
            <button
              type="button"
              key={key}
              aria-pressed={active}
              onClick={() => select(active ? null : tag)}
              className="w-full justify-start gap-2.5 px-2 py-2.5 rounded-xl text-left font-medium hover:bg-canvas aria-pressed:bg-brand-soft aria-pressed:text-brand-hover not-focus-visible:outline-none focus-visible:-outline-offset-2 [&_.merchant-icon]:size-9"
            >
              <MerchantIcon tag={tag} />
              <span className="min-w-0 flex-1 wrap-anywhere">
                {tag.name}
                <small className="font-normal">
                  {count} {count === 1 ? "expense" : "expenses"}
                </small>
              </span>
              <span className="font-semibold">{money(amount)}</span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

export function PersonList({
  expenses,
  name,
}: {
  expenses: Expense[];
  name: (id: string) => string;
}) {
  const shares = spendGroups(expenses, "share");
  const paid = spendGroups(expenses, "paid");
  const people = new Map<
    string,
    { share: number; paid: number; bills: Set<Expense> }
  >();
  for (const [metric, groups] of [
    ["share", shares],
    ["paid", paid],
  ] as const) {
    for (const { key, amount, rows } of groups) {
      const person = people.get(key) ?? {
        share: 0,
        paid: 0,
        bills: new Set<Expense>(),
      };
      person[metric] = amount;
      for (const { expense } of rows) person.bills.add(expense);
      people.set(key, person);
    }
  }
  return (
    <div className="people-spend pt-3.5 [&>details]:border-0 [&>details]:border-t [&>details]:border-solid [&>details]:border-line">
      <small>Shared bills only · Expand a person to see their bills.</small>
      <div className="person-line text-caption min-h-10 text-muted">
        <span>Person</span>
        <span>Share</span>
        <span>Paid</span>
      </div>
      {[...people].map(([id, person]) => (
        <details key={id}>
          <summary className="person-line border-0 min-h-14">
            <span>
              <ChevronDown size={15} />
              {name(id)}
            </span>
            <span>{money(person.share)}</span>
            <span>{money(person.paid)}</span>
          </summary>
          {[...person.bills]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((e) => (
              <div
                key={e.id}
                className="person-line text-caption p-2 bg-canvas border-0 border-solid border-t border-white min-h-14"
              >
                <span>
                  {e.title}
                  <small>{displayDate(e.date)}</small>
                </span>
                <span>{e.shares[id] ? money(e.shares[id]) : "—"}</span>
                <span>{e.payer === id ? money(e.amount) : "—"}</span>
              </div>
            ))}
        </details>
      ))}
    </div>
  );
}
