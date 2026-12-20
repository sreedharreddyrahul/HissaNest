import { useEffect, useState } from "react";
import { ChevronDown, ChartNoAxesCombined, ArrowUpRight } from "lucide-react";
import { indiaToday, type Expense } from "../domain/ledger.ts";
import {
  previousMonth,
  projectionExpenses,
  type SpendingScope,
  type ProjectionExpense,
  spendingTrend,
  spendGroups,
  type Metric,
} from "../domain/trends.ts";
import { displayDate } from "../shared/dates.ts";
import { api } from "./api.ts";
import { money } from "./money.ts";
import { MerchantIcon } from "./merchants.tsx";
import "./trends.css";

type Props = {
  me: string;
  scope: SpendingScope;
  setScope: (scope: SpendingScope) => void;
  month: string;
  nest: string;
  expenses: Expense[];
  name: (id: string) => string;
  compact?: boolean;
  expand?: () => void;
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

function Chart({ data: t, month }: { data: Trend; month: string }) {
  const [cursor, inspect] = useState<number>();
  const prior = t.previous[t.priorDays];
  const high = Math.max(t.spent, prior, t.forecast ?? 0, 100);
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
    <div className="trend-chart">
      <div className="trend-key">
        <span>Spent</span>
        {t.forecast !== null && <span className="projection">Projected</span>}
        {prior > 0 && (
          <span className="baseline">{monthName(previousMonth(month))}</span>
        )}
      </div>
      <div className="trend-plot">
        <div className="trend-scale" aria-hidden="true">
          <span>{compactAmount(high)}</span>
          <span>{compactAmount(high / 2)}</span>
          <span>₹0</span>
        </div>
        <div className="trend-graph">
          <svg
            aria-hidden="true"
            viewBox="0 0 600 150"
            preserveAspectRatio="none"
          >
            {[10, 79, 148].map((v) => (
              <path key={v} d={"M0 " + v + "H600"} stroke="#e6e5f1" />
            ))}
            {prior > 0 && (
              <path
                d={path(t.previous, t.priorDays)}
                stroke="#9a9ab3"
                strokeWidth="2"
              />
            )}
            <path
              d={actual + " L" + x(t.elapsed) + " 148 H0 Z"}
              fill="#7557ef"
              opacity=".09"
            />
            <path d={actual} stroke="#6440dc" strokeWidth="3" />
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
                stroke="#00866d"
                strokeWidth="3"
                strokeDasharray="6 6"
              />
            )}
          </svg>
          {value !== null && (
            <i
              className="trend-marker"
              style={{
                left: x(day) / 6 + "%",
                top: y(value) / 1.5 + "%",
                background: day > t.elapsed ? "#00866d" : "#6440dc",
              }}
            />
          )}
          <input
            aria-label="Inspect cumulative spending by day"
            type="range"
            min={0}
            max={span}
            value={day}
            aria-valuetext={reading}
            onChange={(e) =>
              inspect(
                Math.min(
                  t.forecast === null ? t.elapsed : t.days,
                  Math.max(1, Number(e.target.value)),
                ),
              )
            }
          />
          <div className="trend-ticks">
            {[1, 8, 15, 22, t.days].map((d) => (
              <span key={d} style={{ left: x(d) / 6 + "%" }}>
                {d}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="trend-reading">
        {reading}
        {cursor !== undefined && (
          <button className="link" onClick={() => inspect(undefined)}>
            Reset
          </button>
        )}
      </div>
    </div>
  );
}

function Breakdown({
  metric,
  expenses,
  name,
  total,
}: {
  metric: Metric;
  expenses: ProjectionExpense[];
  name: Props["name"];
  total: number;
}) {
  const rows = spendGroups(expenses, metric);
  return (
    <div className="trend-groups" key={metric}>
      {rows.map(({ key, amount, rows }) => (
        <details key={key}>
          <summary>
            <span>{metric === "category" ? key : name(key)}</span>
            <small>{Math.round((amount / total) * 100)}%</small>
            <b>{money(amount)}</b>
            <ChevronDown size={15} />
            <span className="trend-track">
              <i style={{ width: (100 * amount) / total + "%" }} />
            </span>
          </summary>
          {rows.map(({ expense: e, amount }) => (
            <div className="trend-item" key={e.id}>
              <MerchantIcon tag={e.merchant} />
              <span>
                {e.title}
                <small>
                  {displayDate(e.date)} · {name(e.payer)} paid{" "}
                  {money(e.billAmount ?? e.amount)}
                </small>
              </span>
              <b>{money(amount)}</b>
            </div>
          ))}
        </details>
      ))}
      {!rows.length && <small>No spending recorded for this month.</small>}
    </div>
  );
}

export function Trends({
  me,
  scope,
  setScope,
  month,
  nest,
  expenses,
  name,
  compact,
  expand,
}: Props) {
  const [prior, load] = useState<Expense[] | null>(),
    [retry, again] = useState(0),
    [metric, choose] = useState<"share" | "paid">("share");
  const before = previousMonth(month);
  const today = indiaToday();
  const future = month > today.slice(0, 7);
  useEffect(() => {
    let live = true;
    if (future || month === "2000-01") {
      load([]);
      return;
    }
    load(undefined);
    api({ action: "read", stay: nest, month: before + "-01" }).then(
      (v) => {
        if (live) load(v.expenses);
      },
      () => {
        if (live) load(null);
      },
    );
    return () => {
      live = false;
    };
  }, [before, month, nest, retry, expenses, future]);
  const personal = scope === "Personal";
  const current = projectionExpenses(expenses, scope, me);
  const t = spendingTrend(
    month,
    today,
    current,
    prior ? projectionExpenses(prior, scope, me) : null,
  );
  const baseline = t.previous[t.priorDays];
  const diff = (t.forecast ?? t.spent) - baseline;
  const open = t.days > t.elapsed;
  return (
    <div className="trends">
      <section className="trend-panel">
        <div className="bar">
          <h2>
            <ChartNoAxesCombined size={20} />
            {t.forecast !== null ? "Projected spending" : "Spending overview"}
          </h2>
          <div
            className="trend-switch projection-toggle"
            role="group"
            aria-label="Spending scope"
          >
            {(["Nest", "Personal"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={scope === option}
                onClick={() => setScope(option)}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
        <div className="bar projection-caption">
          <small className="trend-scope">
            {personal
              ? "Your share of shared bills plus your own expenses"
              : "Full value of bills shared by two or more people"}
          </small>
          {compact && (
            <button className="link" onClick={expand}>
              View breakdown <ArrowUpRight size={16} />
            </button>
          )}
        </div>
        {future ? (
          <p>Spending will appear when this month starts.</p>
        ) : (
          <>
            <div className="trend-body">
              <div className="trend-numbers">
                <div>
                  <small>{open ? "Spent so far" : "Total spent"}</small>
                  <b>{money(t.spent)}</b>
                </div>
                {open && (
                  <div>
                    <small>
                      {t.usePace && t.forecast !== null
                        ? "At current pace"
                        : "By month end"}
                    </small>
                    <b className="trend-green">
                      {t.forecast === null ? "—" : money(t.forecast)}
                    </b>
                  </div>
                )}
                {baseline > 0 && (
                  <div>
                    <small>{monthName(before)} total</small>
                    <b>{money(baseline)}</b>
                  </div>
                )}
                {baseline > 0 && (
                  <small className="trend-change">
                    {diff === 0
                      ? "Same as"
                      : Math.abs((diff / baseline) * 100).toFixed(1) +
                        "% " +
                        (diff > 0 ? "above" : "below")}{" "}
                    {monthName(before)}{" "}
                    <span className="trend-mobile-total">
                      ({money(baseline)})
                    </span>
                    {open ? " at month end" : ""}
                  </small>
                )}
              </div>
              {t.spent || baseline ? (
                <Chart key={scope} data={t} month={month} />
              ) : (
                <p>
                  No {personal ? "personal spending" : "shared bills"} recorded
                  yet.
                </p>
              )}
            </div>
            {prior === null ? (
              <div className="trend-note">
                Previous month unavailable.{" "}
                <button className="link" onClick={() => again(retry + 1)}>
                  Retry
                </button>
              </div>
            ) : prior === undefined ? (
              <small>Loading comparison…</small>
            ) : t.forecast !== null ? (
              <details className="trend-note">
                <summary>
                  How the projection works <ChevronDown size={15} />
                </summary>
                {t.usePace ? (
                  <p>
                    There was no {personal ? "personal" : "shared"} spending
                    last month. We add {money(t.expectedVariable)} for the
                    remaining {t.days - t.elapsed} days at this month’s daily
                    average for variable expenses. This estimate excludes future
                    fixed bills.
                  </p>
                ) : (
                  <p>
                    We add {money(t.expectedVariable)} for the remaining{" "}
                    {t.days - t.elapsed} days at last month’s average daily
                    spend on variable expenses, plus {money(t.bills)} for last
                    month’s fixed bills that haven’t appeared yet. The dashed
                    line spreads this estimate across the remaining days.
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
          </>
        )}
      </section>
      {!compact && (
        <div className="trend-breakdowns" key={scope}>
          <section>
            <h2>By category</h2>
            <small>
              {personal ? "Share of your spending" : "Share of Nest spending"}
            </small>
            <Breakdown
              expenses={current}
              metric="category"
              total={t.spent}
              name={name}
            />
          </section>
          <section>
            <div className="bar">
              <h2>{personal ? "By payer" : "By person"}</h2>
              {!personal && (
                <div className="trend-switch">
                  {(["share", "paid"] as const).map((m) => (
                    <button
                      key={m}
                      aria-pressed={metric === m}
                      onClick={() => choose(m)}
                    >
                      {m === "share" ? "Share" : "Paid"}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <small>
              {personal
                ? "Your share grouped by who paid upfront"
                : metric === "share"
                  ? "Each person’s portion of the bills"
                  : "How much each person paid upfront"}
            </small>
            <Breakdown
              expenses={current}
              metric={personal ? "paid" : metric}
              total={t.spent}
              name={name}
            />
          </section>
        </div>
      )}
    </div>
  );
}
