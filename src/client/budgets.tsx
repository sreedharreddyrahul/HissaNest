import { BudgetSkeleton, SkeletonLine } from "./skeletons.tsx";
import { useEffect, useState } from "react";
import {
  Pencil,
  Wallet,
  House,
  X,
  TriangleAlert,
  Plus,
  TrendingUp,
  Repeat2,
  CalendarDays,
} from "lucide-react";
import type { Result } from "../contracts/nest.ts";
import { indiaToday, type Expense } from "../domain/ledger.ts";
import { budgetImpact, budgetStatus } from "../domain/budgets.ts";
import { nestSpending, type SpendingScope } from "../domain/trends.ts";
import { api } from "./api.ts";
import { money } from "./money.ts";
import { Sheet } from "./merchants.tsx";
import { Button, Card, Row } from "./ui.tsx";

type Limits = Result<"getBudgets">;
const titles = { Nest: "Nest budget", Personal: "My budget" };
const scopes = ["Nest", "Personal"] as const;

export function useBudgets(
  stay: string,
  month: string,
  expenses: Expense[],
  admin: boolean,
  locked: boolean,
  guest: boolean,
) {
  const [state, setState] = useState<{ key: string; data: Limits | null }>();
  const [attempt, retry] = useState(0);
  const key = JSON.stringify([stay, month, guest, admin]);
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    api(
      { action: "getBudgets", stay, month: month + "-01" },
      controller.signal,
    ).then(
      (data) => {
        if (live) setState({ key, data });
      },
      () => {
        if (live) setState({ key, data: null });
      },
    );
    return () => {
      controller.abort();
      live = false;
    };
  }, [key, stay, month, expenses, attempt]);
  const data = state?.key === key ? state.data : undefined;
  return {
    data,
    guest,
    month,
    locked,
    admin,
    retry: () => {
      setState(undefined);
      retry((n) => n + 1);
    },
    save: async (
      scope: SpendingScope,
      recurring: boolean,
      limitPaise: number | null,
    ) => {
      const updated = await api({
        action: "setBudget",
        stay,
        month: month + "-01",
        scope,
        recurring,
        limitPaise,
      });
      setState({ key, data: updated });
    },
  };
}
export type BudgetModel = ReturnType<typeof useBudgets>;

function Editor({
  model,
  scope,
  close,
}: {
  model: BudgetModel;
  scope: SpendingScope;
  close: () => void;
}) {
  const config = model.data![scope]!;
  const [amount, change] = useState(
    config.limitPaise ? String(config.limitPaise / 100) : "",
  );
  const past = model.month < indiaToday().slice(0, 7);
  const [repeat, toggle] = useState(!past && config.recurring);
  const [saving, setSaving] = useState(false);
  const [removing, remove] = useState(false);
  const [error, warn] = useState("");
  const label = new Date(model.month + "-01T12:00Z").toLocaleDateString(
    "en-IN",
    { month: "long", year: "numeric" },
  );
  const paise = Math.round(Number(amount) * 100);
  const valid =
    /^\d+(\.\d{1,2})?$/.test(amount) && paise > 0 && paise <= 1_000_000_000_000;
  async function submit(limit: number | null) {
    if (saving) return;
    remove(limit === null);
    setSaving(true);
    warn("");
    try {
      await model.save(scope, repeat, limit);
      close();
    } catch (e) {
      warn(e instanceof Error ? e.message : "Unable to save budget.");
      setSaving(false);
    }
  }
  return (
    <Sheet label={titles[scope]} busy={saving} close={close}>
      <Row>
        <h2>{titles[scope]}</h2>
        <button disabled={saving} aria-label="Close" onClick={close}>
          <X size={20} />
        </button>
      </Row>
      <form
        className="p-0"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) void submit(paise);
        }}
      >
        <p>
          {scope === "Nest"
            ? "Counts each bill shared by two or more people once. All residents can see this limit."
            : "Includes your share of expenses in this Nest, including personal purchases. Only you can see this limit."}
        </p>
        <label>
          Monthly limit (₹)
          <input
            autoFocus
            required
            disabled={saving}
            inputMode="decimal"
            placeholder="Enter amount"
            value={amount}
            onChange={(e) => change(e.target.value.trim())}
          />
        </label>
        {amount && !valid && (
          <small className="text-negative">
            Enter a positive amount up to ₹10,00,00,00,000 with at most two
            decimal places.
          </small>
        )}
        {config.suggestedPaise !== null && (
          <button
            className="text-brand text-[13px] justify-start text-left"
            type="button"
            disabled={saving}
            onClick={() => change(String(config.suggestedPaise! / 100))}
          >
            Use three-month average · {money(config.suggestedPaise)}
          </button>
        )}
        <label>
          Applies to
          <select
            disabled={saving || past}
            value={repeat ? "repeat" : "once"}
            onChange={(e) => toggle(e.target.value === "repeat")}
          >
            <option value="once">{label} only</option>
            {!past && <option value="repeat">{label} onward</option>}
          </select>
        </label>
        <small>
          {repeat
            ? "Repeats monthly until the next scheduled change. Future monthly overrides stay in place."
            : "Other months keep their existing limits."}{" "}
          Unused amounts do not carry over.
        </small>
        {error && <p role="alert">{error}</p>}
        <Button
          loading={saving && !removing && "Saving…"}
          disabled={!valid || saving}
        >
          Save budget
        </Button>
        {config.limitPaise !== null && (
          <Button
            type="button"
            variant="remove"
            disabled={saving}
            loading={saving && removing && "Disabling…"}
            onClick={() => void submit(null)}
          >
            Disable budget {repeat ? "from " + label : "for " + label}
          </Button>
        )}
      </form>
    </Sheet>
  );
}

function BudgetGauge({ spent, limit }: { spent: number; limit: number }) {
  const status = budgetStatus(spent, limit);
  const over = spent > limit;
  const ratio = spent / limit;
  const percent = Math.floor((spent * 1000) / limit) / 10;
  const text =
    over && percent === 100
      ? ">100"
      : percent > 9999
        ? ">9999"
        : String(percent);
  const ink =
    spent >= limit
      ? "text-negative"
      : status === "Near limit"
        ? "text-amber-500"
        : "text-brand";
  // A 270° arc leaves the bottom open. The label still reports usage above 100%.
  const arc = "M25.11 102.89 A55 55 0 1 1 102.89 102.89";
  return (
    <div className="relative w-[clamp(96px,32cqi,144px)] shrink-0">
      <svg
        className={"block w-full " + ink}
        viewBox="0 0 128 112"
        aria-hidden="true"
        fill="none"
        strokeWidth="12"
        strokeLinecap="round"
      >
        <path d={arc} className="stroke-[#eeecf6]" />
        {spent > 0 && (
          <path
            d={arc}
            pathLength="100"
            stroke="currentColor"
            strokeDasharray={Math.min(100, ratio * 100) + " 100"}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pt-[12%]">
        <strong
          className={
            "font-semibold tracking-tight " +
            (text.length > 4
              ? "text-[clamp(13px,4cqi,18px)]"
              : "text-[clamp(16px,5.2cqi,24px)]")
          }
        >
          {text}%
        </strong>
        <span className="text-caption text-muted">used</span>
      </div>
    </div>
  );
}

function BudgetReport({
  spent,
  limit,
  forecast,
}: {
  spent: number;
  limit: number;
  forecast?: number | null;
}) {
  const status = budgetStatus(spent, limit);
  const reached = spent >= limit;
  const projected = forecast != null && forecast > limit;
  const near = status === "Near limit";
  return (
    <div className="@container tabular-nums">
      <div className="flex items-center gap-[clamp(12px,6cqi,32px)] py-4">
        <BudgetGauge spent={spent} limit={limit} />
        <div className="grid min-w-0 gap-1">
          <span
            className={
              "text-caption font-medium " +
              (reached
                ? "text-negative"
                : near
                  ? "text-amber-800"
                  : "text-muted")
            }
          >
            {spent > limit
              ? "Over budget"
              : spent === limit
                ? "Limit reached"
                : near
                  ? "Remaining · Near limit"
                  : "Remaining"}
          </span>
          <strong
            className={
              "text-[clamp(19px,6cqi,28px)] font-semibold tracking-tight wrap-anywhere " +
              (reached ? "text-negative" : "text-ink")
            }
          >
            {money(limit - spent)}
          </strong>
          <span className="text-caption leading-relaxed text-muted wrap-anywhere">
            {money(spent)} of {money(limit)} spent
          </span>
        </div>
      </div>
      {forecast != null && (
        <div className="flex flex-wrap items-center justify-between gap-1 border-0 border-t border-solid border-line pt-3 text-caption">
          <span className="inline-flex items-center gap-1.5 text-muted">
            <TrendingUp size={15} />
            Projected{" "}
            <b className="text-ink font-semibold">{money(forecast)}</b>
          </span>
          <span
            className={
              reached
                ? "font-medium text-muted"
                : projected
                  ? "font-medium text-amber-800"
                  : "font-medium text-positive"
            }
          >
            {projected
              ? money(forecast - limit) + " over budget"
              : forecast === limit
                ? "At budget"
                : "Within budget"}
          </span>
        </div>
      )}
    </div>
  );
}

export function Budgets({
  model,
  spent,
  forecast,
}: {
  model: BudgetModel;
  spent?: Record<SpendingScope, number>;
  forecast?: Partial<Record<SpendingScope, number | null>>;
}) {
  const [editing, edit] = useState<SpendingScope>();
  const { data, admin, locked } = model;
  if (data === undefined)
    return <BudgetSkeleton dashboard={!!spent} personalOnly={model.guest} />;
  if (!data)
    return (
      <small className="mt-4">
        Budgets unavailable.{" "}
        <Button variant="link" onClick={model.retry}>
          Retry
        </Button>
      </small>
    );
  const visible = scopes.filter(
    (s) =>
      data[s] &&
      (data[s]?.limitPaise != null || (!locked && (s === "Personal" || admin))),
  );
  if (!visible.length)
    return spent ? null : (
      <small className="mt-4">No budgets for this finalized month.</small>
    );
  return (
    <>
      <div
        aria-label="Monthly budgets"
        role="group"
        className={
          spent
            ? "content-arrival mt-4 grid gap-4 " +
              (visible.length === 2 ? "min-[761px]:grid-cols-2" : "")
            : "mt-2"
        }
      >
        {visible.map((s) => {
          const config = data[s]!;
          const limit = config.limitPaise;
          const Icon = s === "Nest" ? House : Wallet;
          const title = (
            <h3 className="flex items-center gap-2 text-[15px] font-semibold m-0">
              {titles[s]}
            </h3>
          );
          const action = !locked && (s === "Personal" || admin) && (
            <button
              className="shrink-0 gap-1.5 bg-brand-soft text-brand-hover hover:bg-brand hover:text-white text-caption font-semibold px-3 py-2 min-h-9 rounded-control motion-safe:transition-colors"
              aria-label={(limit ? "Edit " : "Set ") + titles[s]}
              onClick={() => edit(s)}
            >
              {limit ? (
                <>
                  <Pencil size={13} />
                  Edit
                </>
              ) : (
                <>
                  <Plus size={14} />
                  Set budget
                </>
              )}
            </button>
          );
          const description =
            s === "Nest"
              ? "Shared bills · Managed by admin"
              : "Your share · Private to you";
          if (!spent)
            return (
              <div
                key={s}
                className="py-4 border-0 border-b last:border-b-0 border-solid border-line"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    {title}
                    <small className="mt-1">{description}</small>
                  </div>
                  {action}
                </div>
                {limit ? (
                  <div className="flex items-center gap-x-3 gap-y-1 flex-wrap mt-2">
                    <b className="text-heading tracking-tight tabular-nums">
                      {money(limit)}
                    </b>
                    <span className="inline-flex items-center gap-1 text-caption text-muted">
                      {config.recurring ? (
                        <Repeat2 size={14} />
                      ) : (
                        <CalendarDays size={14} />
                      )}
                      {config.recurring ? "Monthly" : "This month only"}
                    </span>
                  </div>
                ) : (
                  <small className="mt-2">No limit set</small>
                )}
              </div>
            );
          return (
            <Card key={s} className="flex flex-col p-5">
              <div className="flex items-center gap-2.5">
                <span className="grid size-8 place-items-center rounded-control text-brand bg-brand-soft">
                  <Icon size={17} />
                </span>
                {title}
                {!limit && <div className="ml-auto">{action}</div>}
              </div>
              {limit ? (
                <BudgetReport
                  limit={limit}
                  spent={spent[s]}
                  forecast={forecast?.[s]}
                />
              ) : (
                <div className="flex-1 flex flex-col justify-center gap-1 mt-3">
                  <strong className="text-heading font-semibold tabular-nums">
                    {money(spent[s])} spent
                  </strong>
                  <small>
                    {s === "Nest"
                      ? "Set a limit for shared bills across your Nest."
                      : "Set a private limit for your share of expenses."}
                  </small>
                </div>
              )}
            </Card>
          );
        })}
      </div>
      {editing && data[editing] && !locked && (
        <Editor model={model} scope={editing} close={() => edit(undefined)} />
      )}
    </>
  );
}

export function BudgetReview({
  data,
  expenses,
  me,
  bill,
  original,
}: {
  data: BudgetModel["data"];
  expenses: Expense[];
  me: string;
  bill: Pick<Expense, "amount" | "shares">;
  original?: Expense;
}) {
  if (!data)
    return (
      <small>
        {data === null ? (
          "Budget check unavailable. You can still save."
        ) : (
          <SkeletonLine label="Checking budgets…" />
        )}
      </small>
    );
  return (
    <>
      {scopes.map((s) => {
        const limit = data[s]?.limitPaise;
        if (!limit) return null;
        const spent =
          s === "Nest"
            ? nestSpending(expenses).total
            : expenses.reduce((sum, e) => sum + (e.shares[me] ?? 0), 0);
        const after = budgetImpact(s, me, spent, bill, original);
        const status = budgetStatus(after, limit);
        if (after <= spent || status === "On track") return null;
        return (
          <div
            role="status"
            key={s}
            className={
              "my-2 p-3 rounded-xl text-[13px] " +
              (after >= limit
                ? "bg-rose-50 text-negative"
                : "bg-amber-50 text-amber-900")
            }
          >
            <b className="flex gap-2 items-center">
              <TriangleAlert size={16} />
              {titles[s]} · {status}
            </b>
            <div className="mt-1">
              {money(spent)} → {money(after)} · {money(limit - after)}{" "}
              {after > limit ? "over" : "left"}
            </div>
          </div>
        );
      })}
    </>
  );
}
