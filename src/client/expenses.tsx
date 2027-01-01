import { unequal } from "../domain/splits.ts";
import type { Bills } from "./bills.tsx";
import { Skeleton } from "./skeletons.tsx";
import { api } from "./api.ts";
import { LinkDialog } from "./staff-link.tsx";
import type { Nest } from "../contracts/nest.ts";
import type { StaffLink } from "../contracts/staff.ts";
import { Button, Card, EmptyState, Row, Select, Tabs } from "./ui.tsx";
import {
  CategoryDonut,
  MerchantBreakdown,
  PersonList,
} from "./expense-breakdown.tsx";
import { RowActions } from "./row-actions.tsx";
import { nestSpending, projectionExpenses } from "../domain/trends.ts";
import { displayDate } from "../shared/dates.ts";
import { useState, useEffect, useMemo } from "react";
import {
  ChevronDown,
  Link2,
  Search,
  Trash2,
  X,
  Pencil,
  Store,
} from "lucide-react";
import {
  categories,
  staffKind,
  type Expense,
  type Kind,
} from "../domain/ledger.ts";
import {
  MerchantPicker,
  MerchantIcon,
  Sheet,
  tagKey,
  type Tag,
} from "./merchants.tsx";
import type { LedgerCommand } from "./api.ts";

const money = (n: number) =>
  "₹" +
  (n / 100).toLocaleString("en-IN", {
    minimumFractionDigits: n % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  });
const views = ["My share", "Paid by me", "All expenses", "By person"] as const;
type Props = {
  bills: Bills;
  nest: Nest;
  month: string;
  revision: number;
  guest: boolean;
  initialAll: boolean;
  onEdit: (e: Expense) => void;
  expenses: Expense[];
  me: string;
  name: (id: string) => string;
  busy: boolean;
  locked: boolean;
  shareLabel: (expense: Expense, id: string) => string;
  post: (data: LedgerCommand, message: string) => Promise<boolean>;
};
export function Expenses({
  bills,
  nest,
  month,
  revision,
  guest,
  initialAll,
  onEdit,
  expenses,
  me,
  name,
  busy,
  locked,
  shareLabel,
  post,
}: Props) {
  const [view, tab] = useState<(typeof views)[number]>(
      initialAll ? "All expenses" : views[0],
    ),
    [query, search] = useState(""),
    [filter, setFilter] = useState<Tag>(null),
    [kind, category] = useState<Kind>(),
    [edit, setEdit] = useState<Expense>(),
    [tag, choose] = useState<Tag>(null),
    [failed, fail] = useState(false);
  const [links, setLinks] = useState<Map<string, StaffLink>>(),
    [linkError, linkFailed] = useState(false),
    [attempt, retry] = useState(0),
    [detail, inspect] = useState<Expense>();
  const hasStaff = !guest && expenses.some((e) => staffKind(e.kind));
  const invoices = useMemo(() => {
    const map = new Map<string, (typeof bills.rows)[number]>();
    if (!guest)
      for (const o of bills.rows)
        if (o.payment) map.set(o.payment.expense, o);
    return map;
  }, [guest, bills.rows]);
  useEffect(() => {
    const controller = new AbortController();
    if (!hasStaff) return;
    let live = true;
    linkFailed(false);
    api({ action: "staffLinks", stay: nest.id, month }, controller.signal)
      .then((rows) => {
        if (live) setLinks(new Map(rows.map((r) => [r.expense, r])));
      })
      .catch(() => {
        if (live) linkFailed(true);
      });
    return () => {
      controller.abort();
      live = false;
    };
  }, [hasStaff, nest.id, month, revision, attempt]);
  const q = query.trim().toLowerCase().replace(/[₹,]/g, "");
  const mine = view === "My share";
  const byPerson = view === "By person" && !guest;
  const source = byPerson ? nestSpending(expenses).shared : expenses;
  const matches = source.filter(
    (e) =>
      (!kind || e.kind === kind) &&
      (view !== "Paid by me" || e.payer === me) &&
      (!mine || e.shares[me]) &&
      (!q ||
        [
          e.title,
          ...(!guest ? [links?.get(e.id)?.name] : []),
          e.merchant?.name,
          e.amount / 100,
          categories[e.kind],
          name(e.payer),
          ...(byPerson ? Object.keys(e.shares).map(name) : []),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q)),
  );
  const visible = filter
    ? matches.filter((e) => tagKey(e.merchant) === tagKey(filter))
    : matches;
  const days = new Map<string, Expense[]>();
  for (const e of visible) {
    if (!days.has(e.date)) days.set(e.date, []);
    days.get(e.date)!.push(e);
  }
  const subtotal = (list: Expense[]) =>
    money(list.reduce((s, e) => s + (mine ? e.shares[me] : e.amount), 0));
  const active = q || filter || kind;
  const viewKey = JSON.stringify([month, view, q, kind, tagKey(filter)]);
  // Limit DOM work only. Search, charts and daily totals use the entire result.
  const batch = 80;
  const [windowSize, resize] = useState({ key: viewKey, count: batch });
  const limit = windowSize.key === viewKey ? windowSize.count : batch;
  const more = () => resize({ key: viewKey, count: limit + batch });
  let remaining = limit;
  const groups = [];
  for (const [date, list] of days) {
    if (remaining <= 0) break;
    groups.push({ date, list, shown: list.slice(0, remaining) });
    remaining -= list.length;
  }
  return (
    <div className="expense-layout grid gap-3.5 desktop:grid-cols-[minmax(0,1fr)_clamp(310px,35%,395px)] desktop:gap-4.5">
      <Card className="expense-feed @container tabular-nums flex flex-col min-h-0">
        {hasStaff && !links && !linkError && (
          <span className="sr-only" role="status">
            Loading salary links…
          </span>
        )}
        {linkError && (
          <Button variant="link" onClick={() => retry((n) => n + 1)}>
            Couldn’t load salary links. Retry
          </Button>
        )}
        {detail && !guest && (
          <LinkDialog
            stay={nest.id}
            expense={detail}
            link={links?.get(detail.id)}
            payer={name(detail.payer)}
            revision={revision}
            canEdit={nest.isAdmin || detail.payer === me}
            close={() => inspect(undefined)}
            done={() => {
              inspect(undefined);
              setLinks(undefined);
              retry((n) => n + 1);
            }}
          />
        )}
        <Tabs
          label="Monthly expenses"
          options={views.filter((v) => !guest || v !== "By person")}
          value={view}
          onChange={tab}
        />
        <div className="feed-tools flex items-center gap-2.5 @max-[530px]:flex-wrap @max-[530px]:gap-2">
          <label className="flex items-center gap-2.5 flex-1 min-w-0 bg-canvas rounded-xl px-3 text-muted @max-[530px]:basis-full focus-within:outline-solid focus-within:outline-2 focus-within:outline-brand">
            <Search size={18} />
            <input
              className="border-0 bg-transparent px-0 py-3 font-normal text-body focus:outline-none"
              type="search"
              aria-label="Search expenses"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="Search expenses or merchants"
            />
          </label>
          <MerchantPicker
            filter
            expenses={expenses}
            tag={filter}
            choose={setFilter}
          />
          <Select
            wrapperClassName="w-39 @max-[530px]:flex-1"
            aria-label="Filter by category"
            value={kind ?? ""}
            onChange={(e) => category((e.target.value as Kind) || undefined)}
          >
            <option value="">All categories</option>
            {[...new Set(expenses.map((e) => e.kind))]
              .sort((a, b) => categories[a].localeCompare(categories[b]))
              .map((k) => (
                <option key={k} value={k}>
                  {categories[k]}
                </option>
              ))}
          </Select>
        </div>
        {active && (
          <div className="feed-filters" aria-live="polite">
            {filter && (
              <button onClick={() => setFilter(null)}>
                {filter.name} <X size={14} />
              </button>
            )}
            {kind && (
              <button onClick={() => category(undefined)}>
                {categories[kind]} <X size={14} />
              </button>
            )}
            <span>
              {visible.length} matching{" "}
              {visible.length === 1 ? "expense" : "expenses"}
            </span>
            <b>
              {mine ? "Your share" : "Total"} · {subtotal(visible)}
            </b>
          </div>
        )}
        <div
          className="expense-scroll overflow-y-auto pr-1 -mr-1 max-h-[clamp(220px,32dvh,410px)] desktop:max-h-none desktop:flex-1"
          role="region"
          aria-label={view + " list"}
          tabIndex={0}
          key={viewKey}
          onScroll={(e) => {
            const el = e.currentTarget;
            el.querySelector<HTMLElement>(
              ".row-options:popover-open",
            )?.hidePopover();
            if (
              !byPerson &&
              limit < visible.length &&
              el.scrollHeight - el.scrollTop - el.clientHeight < 350
            )
              more();
          }}
        >
          {!visible.length && (
            <EmptyState>
              <h3>
                {active
                  ? "No matching expenses"
                  : !expenses.length
                    ? "No expenses this month"
                    : mine
                      ? "No shares this month"
                      : byPerson
                        ? "No shared bills this month"
                        : "No expenses paid by you"}
              </h3>
              {active ? (
                <Button
                  variant="link"
                  onClick={() => {
                    search("");
                    setFilter(null);
                    category(undefined);
                  }}
                >
                  Clear filters
                </Button>
              ) : !expenses.length ? (
                <p>
                  {locked
                    ? "This month is finalized."
                    : "Shared purchases will appear here."}
                </p>
              ) : null}
            </EmptyState>
          )}
          {byPerson
            ? visible.length > 0 && (
                <PersonList expenses={visible} name={name} />
              )
            : groups.map(({ date, list, shown }) => (
                <div key={date}>
                  <div className="feed-date">
                    {displayDate(date)}
                    {list.length > 1 && (
                      <b>
                        {list.length} expenses · {subtotal(list)}
                      </b>
                    )}
                  </div>
                  {shown.map((e) => {
                    const invoice = guest ? undefined : invoices.get(e.id);
                    const link = guest ? undefined : links?.get(e.id);
                    const canLink =
                      !guest &&
                      links &&
                      staffKind(e.kind) &&
                      (nest.isAdmin || e.payer === me);
                    const own = e.payer === me,
                      part = e.shares[me] ?? 0,
                      lent = own && e.amount > part;
                    return (
                      <div
                        className="expense-row flex items-start [&>details]:min-w-0 [&>details]:flex-1"
                        key={e.id}
                      >
                        <details>
                          <summary>
                            <MerchantIcon tag={e.merchant} />
                            <span>
                              {invoice ? (
                                <span>
                                  {invoice.profile.name}{" "}
                                  <span className="inline-flex rounded-lg bg-brand-soft text-brand text-[11px] px-2 py-1">
                                    Bill · {invoice.period.slice(0, 7)}
                                  </span>
                                </span>
                              ) : hasStaff &&
                                !links &&
                                !linkError &&
                                staffKind(e.kind) ? (
                                <Skeleton className="h-3 w-28 skeleton-delay" />
                              ) : link ? (
                                link.name +
                                " · " +
                                link.period.slice(0, 7) +
                                " salary"
                              ) : (
                                e.merchant?.name || e.title
                              )}
                              <small>
                                {link
                                  ? link.roles.join(" · ")
                                  : e.merchant && e.title !== e.merchant.name
                                    ? e.title
                                    : categories[e.kind]}{" "}
                                · {name(e.payer)} paid
                              </small>
                            </span>
                            <strong>
                              {money(mine ? part : e.amount)}
                              <small className={!mine && lent ? "credit" : ""}>
                                {mine
                                  ? "of " + money(e.amount)
                                  : lent
                                    ? "You lent " + money(e.amount - part)
                                    : part
                                      ? "Your share " + money(part)
                                      : "Not included"}
                              </small>
                            </strong>
                            <ChevronDown size={15} />
                          </summary>
                          <div className="shares">
                            <small>
                              {categories[e.kind]} · {name(e.payer)} paid{" "}
                              {money(e.amount)} ·{" "}
                              {unequal(e.amount, e.shares)
                                ? "Custom split"
                                : "Equal split"}
                            </small>
                            {Object.entries(e.shares).map(([id, value]) => (
                              <Row key={id}>
                                {shareLabel(e, id)}
                                <b>{money(value)}</b>
                              </Row>
                            ))}
                          </div>
                        </details>
                        {link && (
                          <button
                            aria-label={"Salary details for " + link.name}
                            title="Linked staff salary"
                            onClick={() => inspect(e)}
                            className="shrink-0 size-9 text-brand rounded-lg hover:bg-brand-soft"
                          >
                            <Link2 size={17} />
                          </button>
                        )}
                        {(invoice || canLink || (!locked && own)) && (
                          <RowActions label={e.title} busy={busy}>
                            {invoice && (
                              <button onClick={() => bills.inspect(invoice)}>
                                <Link2 size={16} />
                                View linked bill
                              </button>
                            )}
                            {canLink && (
                              <button onClick={() => inspect(e)}>
                                <Link2 size={16} />
                                {link ? "Manage salary link" : "Link to staff"}
                              </button>
                            )}
                            {!locked && own && (
                              <>
                                {!invoice && (
                                  <>
                                    <button onClick={() => onEdit(e)}>
                                      <Pencil size={16} />
                                      Edit expense
                                    </button>
                                    <button
                                      onClick={() => {
                                        fail(false);
                                        choose(e.merchant ?? null);
                                        setEdit(e);
                                      }}
                                    >
                                      <Store size={16} />
                                      {e.merchant
                                        ? "Change merchant"
                                        : "Add merchant"}
                                    </button>
                                  </>
                                )}
                                <button
                                  className="destructive"
                                  onClick={() =>
                                    confirm(
                                      "Remove this expense and all its shares?",
                                    ) &&
                                    void post(
                                      {
                                        action: "removeExpense",
                                        expense: e.id,
                                      },
                                      "Expense removed",
                                    )
                                  }
                                >
                                  <Trash2 size={16} />
                                  Remove expense
                                </button>
                              </>
                            )}
                          </RowActions>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
          {!byPerson && limit < visible.length && (
            <Button variant="link" className="w-full py-3" onClick={more}>
              Show more expenses
            </Button>
          )}
        </div>
        {edit && (
          <Sheet
            label="Edit merchant"
            busy={busy}
            close={() => setEdit(undefined)}
          >
            <Row>
              <h2>Edit merchant</h2>
              <button disabled={busy} onClick={() => setEdit(undefined)}>
                Cancel
              </button>
            </Row>
            <p>
              {edit.title} · {money(edit.amount)}
            </p>
            <MerchantPicker
              expenses={expenses}
              tag={tag}
              choose={choose}
              onlyKind={edit.kind}
            />
            {failed && (
              <p role="alert">
                Could not save. Refresh the month and check the current expense.
              </p>
            )}
            <Button
              loading={busy && "Saving…"}
              disabled={busy || !tag?.id || tag.id === edit.merchant?.id}
              onClick={async () => {
                if (!tag?.id) return;
                if (
                  await post(
                    {
                      action: "setExpenseMerchant",
                      expense: edit.id,
                      merchant: { id: tag.id },
                    },
                    "Merchant updated",
                  )
                )
                  setEdit(undefined);
                else fail(true);
              }}
            >
              Save merchant
            </Button>
          </Sheet>
        )}
      </Card>
      <div className="flex flex-col gap-4 min-h-0 min-w-0">
        <CategoryDonut
          key={viewKey}
          expenses={
            mine ? projectionExpenses(visible, "Personal", me) : visible
          }
          scope={
            (byPerson
              ? "Shared bills"
              : guest && view === "All expenses"
                ? "Your transactions"
                : view) + (active ? " · Filtered" : "")
          }
          filtered={!!kind}
          select={category}
        />
        <MerchantBreakdown
          expenses={matches}
          shareOf={mine ? me : undefined}
          selected={filter}
          select={setFilter}
        />
      </div>
    </div>
  );
}
