import { SkeletonLine } from "./skeletons.tsx";
import { Budgets, type BudgetModel } from "./budgets.tsx";
import { Button, Card, Row, Segments } from "./ui.tsx";
import { useMemo, useEffect, useState } from "react";
import { ChevronDown, CircleHelp } from "lucide-react";
import { indiaToday, type Expense } from "../domain/ledger.ts";
import {
  previousMonth,
  projectionExpenses,
  type SpendingScope,
  spendingTrend,
} from "../domain/trends.ts";
import { displayDate } from "../shared/dates.ts";
import { api } from "./api.ts";
import { money } from "./money.ts";

type Props = {
  budgets: BudgetModel;
  guest: boolean;
  me: string;
  scope: SpendingScope;
  setScope: (scope: SpendingScope) => void;
  month: string;
  nest: string;
  expenses: Expense[];
};
const compactAmount = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 1,
    notation: "compact",
    style: "currency",
    currency: "INR",
  }).format(amount / 100);
const monthName = (month: string) =>
  new Date(month + "-01T12:00Z").toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
  });
type Trend = ReturnType<typeof spendingTrend>;

function Metric({
  label,
  amount,
  help,
}: {
  label: string;
  amount: number | null;
  help: string;
}) {
  return (
    <div className="min-w-0">
      <button
        type="button"
        className="group flex items-center gap-1 text-muted text-body hover:text-brand"
        aria-label={label + " information"}
        aria-description={help}
      >
        {label}
        <CircleHelp size={15} />
        <span
          role="tooltip"
          className="invisible pointer-events-none absolute left-0 top-full z-10 mt-1 max-w-72 rounded-control border border-solid border-line bg-surface p-3 text-left text-caption text-ink shadow-float group-hover:visible group-focus:visible"
        >
          {help}
        </span>
      </button>
      <b className="block mt-1 text-2xl font-semibold tracking-tight wrap-anywhere max-[560px]:text-heading">
        {amount === null ? "—" : money(amount)}
      </b>
    </div>
  );
}

function Chart({
  data: t,
  month,
  limit,
}: {
  data: Trend;
  month: string;
  limit?: number | null;
}) {
  const [selected, inspect] = useState<number>();
  const [hover, preview] = useState<number>();
  const cursor = hover ?? selected;
  const prior = t.previous[t.priorDays];
  const high = Math.max(
    t.spent,
    prior,
    t.forecast ?? 0,
    limit ? limit * 1.08 : 0,
    100,
  );
  const span = prior ? Math.max(t.days, t.priorDays) : t.days;
  const x = (day: number) => (day / span) * 600;
  const y = (amount: number) => 148 - (amount / high) * 138;
  const path = (points: number[], end: number) =>
    points
      .slice(0, end + 1)
      .map((v, i) => (i ? "L" : "M") + x(i) + " " + y(v))
      .join(" ");
  const actual = path(t.actual, t.elapsed);
  const day = Math.min(
    cursor ?? t.elapsed,
    t.forecast === null ? t.elapsed : t.days,
  );
  const value =
    day <= t.elapsed
      ? t.actual[day]
      : t.forecast === null
        ? null
        : Math.round(
            t.spent +
              ((t.forecast - t.spent) * (day - t.elapsed)) /
                (t.days - t.elapsed),
          );
  const reading =
    displayDate(month + "-" + String(day).padStart(2, "0")) +
    " · " +
    (day > t.elapsed ? "Projected " : "Spent ") +
    (value === null ? "—" : money(value));
  return (
    <div className="min-w-0">
      <div className="mt-3 flex flex-wrap justify-end items-center gap-3.5 text-caption text-muted max-[760px]:justify-center max-[760px]:gap-2.5 max-[760px]:text-[11px] [&>span]:flex [&>span]:items-center [&>span]:gap-1.5">
        <span>
          <i className="h-0.5 w-4 bg-brand" />
          Spent
        </span>
        {t.forecast !== null && (
          <span>
            <i className="w-4 border-0 border-t-2 border-dashed border-brand" />
            Projected
          </span>
        )}
        {limit && (
          <span>
            <i className="w-4 border-0 border-t-2 border-dotted border-amber-600" />
            Budget · {money(limit)}
          </span>
        )}
        {prior > 0 && (
          <span>
            <i className="h-0.5 w-4 bg-comparison" />
            {monthName(previousMonth(month))}
          </span>
        )}
      </div>
      <div className="mt-2.5 mr-2.5 mb-5 flex h-48 gap-2.5 text-[11px] text-muted max-[760px]:h-36">
        <div
          className="flex flex-col justify-between pt-1 text-right translate-y-[3px]"
          aria-hidden="true"
        >
          <span>{compactAmount(high)}</span>
          <span>{compactAmount(high / 2)}</span>
          <span>₹0</span>
        </div>
        <div className="relative flex-1 min-w-0 has-focus-visible:outline-2 has-focus-visible:outline-solid has-focus-visible:outline-brand has-focus-visible:outline-offset-4">
          <svg
            aria-hidden="true"
            className="h-full w-full overflow-visible fill-none [&_path]:[vector-effect:non-scaling-stroke] [&_path]:[stroke-linejoin:round]"
            viewBox="0 0 600 150"
            preserveAspectRatio="none"
          >
            {[10, 79, 148].map((v) => (
              <path
                key={v}
                d={"M0 " + v + "H600"}
                className="stroke-line"
                strokeDasharray="4 4"
              />
            ))}
            {limit && (
              <path
                d={"M0 " + y(limit) + "H600"}
                className="stroke-amber-600"
                strokeWidth="2"
                strokeDasharray="2 4"
              />
            )}
            {prior > 0 && (
              <path
                d={path(t.previous, t.priorDays)}
                className="stroke-comparison"
                strokeWidth="2"
              />
            )}
            <path
              d={actual + " L" + x(t.elapsed) + " 148 H0 Z"}
              className="fill-brand"
              opacity=".05"
            />
            <path d={actual} className="stroke-brand" strokeWidth="3" />
            {t.forecast !== null && (
              <path
                d={
                  "M" +
                  x(t.elapsed) +
                  " " +
                  y(t.spent) +
                  " L" +
                  x(t.days) +
                  " " +
                  y(t.forecast)
                }
                className="stroke-brand"
                strokeWidth="3"
                strokeDasharray="6 6"
              />
            )}
          </svg>
          {value !== null && (
            <i
              className="pointer-events-none absolute size-3 -translate-1/2 rounded-full border-2 border-solid border-white shadow-sm"
              style={{
                left: x(day) / 6 + "%",
                top: y(value) / 1.5 + "%",
                background: "var(--color-brand)",
              }}
            />
          )}
          {cursor !== undefined && (
            <span
              aria-hidden="true"
              className="absolute pointer-events-none rounded-lg bg-ink px-2.5 py-1.5 text-caption text-white shadow-float -translate-x-1/2 whitespace-nowrap"
              style={{
                left: "clamp(65px, " + x(day) / 6 + "%, 100% - 65px)",
                top: value !== null && y(value) < 50 ? "60%" : "8%",
              }}
            >
              {day > t.elapsed ? "Projected" : "Spent"} ·{" "}
              {value === null ? "—" : money(value)}
            </span>
          )}
          <input
            className="absolute inset-0 size-full cursor-crosshair m-0 p-0 opacity-0"
            aria-label="Inspect cumulative spending by day"
            type="range"
            min={0}
            max={span}
            value={day}
            aria-valuetext={reading}
            onPointerMove={(e) => {
              if (e.pointerType !== "mouse" || e.buttons) return;
              const box = e.currentTarget.getBoundingClientRect();
              preview(
                Math.max(
                  1,
                  Math.round(((e.clientX - box.left) / box.width) * span),
                ),
              );
            }}
            onPointerLeave={() => preview(undefined)}
            onPointerDown={() => preview(undefined)}
            onKeyDown={() => preview(undefined)}
            onChange={(e) =>
              inspect(
                Math.min(
                  t.forecast === null ? t.elapsed : t.days,
                  Math.max(1, Number(e.target.value)),
                ),
              )
            }
          />
          <div className="[&>span]:absolute [&>span]:top-[calc(100%+4px)] [&>span]:-translate-x-1/2">
            {[1, 8, 15, 22, t.days].map((d) => (
              <span key={d} style={{ left: x(d) / 6 + "%" }}>
                {d}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center min-h-8 gap-2 text-caption text-muted">
        {reading}
        {selected !== undefined && (
          <Button variant="link" onClick={() => inspect(undefined)}>
            Reset
          </Button>
        )}
      </div>
    </div>
  );
}

export function Trends({
  budgets,
  guest,
  me,
  scope,
  setScope,
  month,
  nest,
  expenses,
}: Props) {
  const [prior, load] = useState<Expense[] | null>(),
    [retry, again] = useState(0);
  const before = previousMonth(month);
  const today = indiaToday();
  const future = month > today.slice(0, 7);
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    if (future || month === "2000-01") {
      load([]);
      return;
    }
    // Trends is keyed by Nest and month. Keep this month's comparison on refresh.
    load((current) => current ?? undefined);
    api(
      { action: "read", stay: nest, month: before + "-01" },
      controller.signal,
    ).then(
      (v) => {
        if (live) load(v.expenses);
      },
      () => {
        if (live) load(null);
      },
    );
    return () => {
      controller.abort();
      live = false;
    };
  }, [before, month, nest, retry, expenses, future]);
  const personal = scope === "Personal";
  const [mine, shared] = useMemo(() => {
    const trend = (s: SpendingScope) =>
      spendingTrend(
        month,
        today,
        projectionExpenses(expenses, s, me),
        prior ? projectionExpenses(prior, s, me) : null,
      );
    return [trend("Personal"), guest ? null : trend("Nest")] as const;
  }, [month, today, expenses, me, prior, guest]);
  const meters = (
    <Budgets
      model={budgets}
      spent={{ Nest: shared?.spent ?? 0, Personal: mine.spent }}
      forecast={
        budgets.locked
          ? undefined
          : { Nest: shared?.forecast, Personal: mine.forecast }
      }
    />
  );
  if (!shared) return meters;
  const t = personal ? mine : shared;
  const limit = budgets.data?.[scope]?.limitPaise;
  const baseline = t.previous[t.priorDays];
  const diff = (t.forecast ?? t.spent) - baseline;
  const open = t.days > t.elapsed;
  return (
    <>
      {meters}
      <div className="min-w-0 tabular-nums mt-5">
        <Card className="trend-panel [&_p]:mt-3 [&_p]:text-[13px]">
          <Row>
            <h2>
              {t.forecast !== null ? "Projected spending" : "Spending overview"}
            </h2>
            <Segments
              label="Spending scope"
              options={["Nest", "Personal"] as const}
              value={scope}
              onChange={setScope}
            />
          </Row>
          {future ? (
            <p>Spending will appear when this month starts.</p>
          ) : (
            <>
              <div className="relative mt-3 flex flex-wrap gap-x-10 gap-y-2 max-[560px]:gap-x-4">
                <Metric
                  label={open ? "Spent so far" : "Total spent"}
                  amount={t.spent}
                  help={
                    personal
                      ? "Your share of shared bills plus your own expenses."
                      : "Full value of bills shared by two or more people. Each bill counts once."
                  }
                />
                {open && (
                  <Metric
                    label="Projected total"
                    amount={t.forecast}
                    help={
                      t.usePace
                        ? "Month-end estimate using this month’s daily average for variable expenses."
                        : "Month-end estimate including spending so far, expected variable expenses and fixed bills from last month that haven’t appeared yet."
                    }
                  />
                )}
                {!open && baseline > 0 && (
                  <Metric
                    label={monthName(before)}
                    amount={baseline}
                    help="Total spending for the previous month in the same scope."
                  />
                )}
              </div>
              {baseline > 0 && (
                <small className="mt-2 font-medium text-brand-hover">
                  {diff === 0
                    ? "Same as"
                    : Math.abs((diff / baseline) * 100).toFixed(1) +
                      "% " +
                      (diff > 0 ? "above" : "below")}{" "}
                  {monthName(before)} {open && "(" + money(baseline) + ")"}
                  {t.forecast !== null
                    ? " at month end"
                    : open
                      ? " so far"
                      : ""}
                </small>
              )}
              {t.spent || baseline || limit ? (
                <Chart limit={limit} key={scope} data={t} month={month} />
              ) : (
                <p>
                  No {personal ? "personal spending" : "shared bills"} recorded
                  yet.
                </p>
              )}
              <Row className="mt-3 border-0 border-t border-solid border-line pt-4 empty:hidden">
                {prior === null ? (
                  <div className="text-caption first-of-type:mt-0 [&>summary]:border-0 [&>summary]:pt-0 [&>summary]:text-brand [&>summary]:text-caption open:[&_svg]:rotate-180">
                    Previous month unavailable.{" "}
                    <Button variant="link" onClick={() => again(retry + 1)}>
                      Retry
                    </Button>
                  </div>
                ) : prior === undefined ? (
                  <SkeletonLine label="Loading comparison…" width="w-48" />
                ) : t.forecast !== null ? (
                  <details className="text-caption first-of-type:mt-0 [&>summary]:border-0 [&>summary]:pt-0 [&>summary]:text-brand [&>summary]:text-caption open:[&_svg]:rotate-180">
                    <summary>
                      How the projection works <ChevronDown size={15} />
                    </summary>
                    {t.usePace ? (
                      <p>
                        There was no {personal ? "personal" : "shared"} spending
                        last month. We add {money(t.expectedVariable)} for the
                        remaining {t.days - t.elapsed} days at this month’s
                        daily average for variable expenses. This estimate
                        excludes future fixed bills.
                      </p>
                    ) : (
                      <p>
                        We add {money(t.expectedVariable)} for the remaining{" "}
                        {t.days - t.elapsed} days at last month’s average daily
                        spend on variable expenses, plus {money(t.bills)} for
                        last month’s fixed bills that haven’t appeared yet. The
                        dashed line spreads this estimate across the remaining
                        days.
                      </p>
                    )}
                  </details>
                ) : (
                  open && (
                    <small>
                      A projection needs last month’s spending or at least seven
                      days of this month and a recorded variable expense.
                    </small>
                  )
                )}
              </Row>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
