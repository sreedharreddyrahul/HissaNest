import { NestChat } from "./chat.tsx";
import { PhotoEditor, EditPhoto, type Photo } from "./profile-photo.tsx";
import {
  outstanding,
  estimatePayments,
  settlementGroups,
  shareStatus,
} from "../domain/settlements.ts";
import { nestSpending, type SpendingScope } from "../domain/trends.ts";
import { Trends } from "./trends.tsx";
import { money } from "./money.ts";
import { Settlements } from "./settlements.tsx";
import { displayDate } from "../shared/dates.ts";
import { DateField } from "./date-field.tsx";
import { Expenses } from "./expenses.tsx";
import { MerchantPicker, MerchantIcon, Sheet, type Tag } from "./merchants.tsx";
import type { Resident, Nest, View } from "../contracts/nest.ts";
import type { LedgerCommand } from "./api.ts";
import { useState, type ReactNode } from "react";
import {
  House,
  LayoutDashboard,
  ReceiptText,
  RefreshCw,
  CalendarDays,
  Users,
  ArrowRightLeft,
  Settings,
  ArrowRight,
  Plus,
  UserPlus,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronLeft,
  ChevronRight,
  Wallet,
  ChartPie,
  ShoppingBasket,
  Utensils,
  Zap,
  Wifi,
  Trash2,
  ChevronDown,
} from "lucide-react";
import { Profile } from "./profile.tsx";
import { Logo } from "./logo.tsx";
import {
  categories,
  equal,
  fixed,
  lastDay,
  indiaToday,
  balances,
  type Expense,
} from "../domain/ledger.ts";

export const tabs = [
  "Dashboard",
  "Expenses",
  "Availability",
  "Housemates",
  "Settlements",
  "Settings",
] as const;
export type Tab = (typeof tabs)[number];
const icons = [
  LayoutDashboard,
  ReceiptText,
  CalendarDays,
  Users,
  ArrowRightLeft,
  Settings,
];
const total = (list: Expense[], read: (e: Expense) => number) =>
  list.reduce((s, e) => s + read(e), 0);
type Props = {
  photo: Photo;
  nest: Nest;
  nests: Nest[];
  members: Resident[];
  ledger: View;
  days: string;
  month: string;
  tab: Tab;
  busy: boolean;
  refreshExpenses: () => Promise<void>;
  refreshChat: () => Promise<void>;
  go: (t: Tab) => void;
  open: (form: string) => void;
  change: (id: string) => void;
  move: (n: number) => void;
  signOut: () => void;
  post: (data: LedgerCommand, message: string) => Promise<boolean>;
  recovery: ReactNode;
  calendar: ReactNode;
  housemates: ReactNode;
  art: ReactNode;
  feedback: ReactNode;
  overlay?: ReactNode;
};
function Entry({
  members,
  nest,
  month,
  busy,
  post,
  ledger,
  feedback,
  cancel,
}: Pick<
  Props,
  "members" | "nest" | "month" | "busy" | "post" | "ledger" | "feedback"
> & {
  cancel: () => void;
}) {
  const [tag, chooseTag] = useState<Tag>(null);
  const kind = tag?.suggestedKind;
  const owners = !!kind && fixed(kind);
  const [note, setNote] = useState(""),
    [query, search] = useState(""),
    [review, showReview] = useState(false),
    [value, set] = useState(""),
    [selected, pick] = useState<string[]>([nest.me]);
  const max = [indiaToday(), lastDay(month)].sort()[0];
  const [date, choose] = useState(max);
  const amount = Math.round(Number(value) * 100);
  const eligible = members.filter(
    (m) => m.start <= date && (!m.end || m.end >= date),
  );
  const group = eligible.filter((m) =>
    owners ? m.role === "OWNER" : selected.includes(m.id),
  );
  const ids = group.map((m) => m.id);
  const shares = equal(amount, ids);
  const allowed = eligible.some((m) => m.id === nest.me);
  const valid =
    !busy &&
    !!kind &&
    !!tag?.id &&
    allowed &&
    ids.length > 0 &&
    amount >= ids.length &&
    amount <= 100000000;
  return (
    <Sheet label="Add expense" close={cancel} busy={busy}>
      <div className="entry">
        <div className="bar">
          <h2>Add expense</h2>
          <button onClick={cancel} disabled={busy}>
            Cancel
          </button>
        </div>
        {feedback}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) showReview(true);
          }}
        >
          <MerchantPicker
            expenses={ledger.expenses}
            tag={tag}
            choose={chooseTag}
          />
          <div className="fields">
            <label>
              Amount (₹)
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                max="1000000"
                placeholder="0.00"
                value={value}
                onChange={(e) => set(e.target.value)}
              />
            </label>
            <DateField
              label="Expense date"
              initial={max}
              min={month + "-01"}
              max={max}
              onChange={choose}
            />
          </div>
          <label>
            Note (optional)
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={80}
              placeholder="What was this for?"
            />
          </label>
          <div className="split-heading">
            <h3>
              {owners
                ? "Shared by " +
                  ids.length +
                  (ids.length === 1 ? " owner" : " owners")
                : "Split equally · " + ids.length + " of " + eligible.length}
            </h3>
            {!owners && (
              <button
                type="button"
                onClick={() =>
                  pick(
                    ids.length === eligible.length
                      ? []
                      : eligible.map((m) => m.id),
                  )
                }
              >
                {ids.length === eligible.length
                  ? "Clear"
                  : "Select all (" + eligible.length + ")"}
              </button>
            )}
          </div>
          {owners && (
            <p>All owners on this date share the bill, including those away.</p>
          )}
          {!owners && eligible.length > 6 && (
            <input
              aria-label="Search people"
              placeholder="Search people"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          )}
          <div className="split-members">
            {(owners
              ? group
              : eligible.filter((m) =>
                  m.name.toLowerCase().includes(query.trim().toLowerCase()),
                )
            ).map((m) => (
              <label key={m.id} className="participant">
                <span className="split-avatar">
                  {m.name.slice(0, 1).toUpperCase()}
                </span>
                {m.name}
                {m.id === nest.me ? " (you)" : ""}
                <b>{ids.includes(m.id) ? money(shares[m.id]) : "—"}</b>
                {!owners && (
                  <input
                    type="checkbox"
                    checked={ids.includes(m.id)}
                    onChange={(e) =>
                      pick(
                        e.target.checked
                          ? [...selected, m.id]
                          : selected.filter((id) => id !== m.id),
                      )
                    }
                  />
                )}
              </label>
            ))}
          </div>
          {!allowed ? (
            <small>Choose a date when you were a resident.</small>
          ) : !ids.length ? (
            <small>
              {owners
                ? "No eligible owners on this date."
                : "Choose at least one person."}
            </small>
          ) : amount > 0 && amount < ids.length ? (
            <small>Each share must be at least one paisa.</small>
          ) : null}
          {!owners &&
            selected.some((id) => !eligible.some((m) => m.id === id)) && (
              <small>
                Excluded for this date:{" "}
                {members
                  .filter((m) => selected.includes(m.id) && !ids.includes(m.id))
                  .map((m) => m.name)
                  .join(", ")}
              </small>
            )}
          <div className="split-footer">
            <small aria-live="polite">
              You pay {money(amount)} · Your share {money(shares[nest.me] ?? 0)}
            </small>
            <button className="primary" disabled={!valid}>
              Review split
            </button>
          </div>
        </form>
        {review && tag?.id && kind && (
          <Sheet
            label="Review split"
            busy={busy}
            close={() => showReview(false)}
          >
            <div className="bar">
              <h2>Review split</h2>
              <button disabled={busy} onClick={() => showReview(false)}>
                Back
              </button>
            </div>
            <div className="review-merchant">
              <MerchantIcon tag={tag} />
              <div>
                <strong>{tag.name}</strong>
                <small>
                  {categories[kind]} · {displayDate(date)}
                </small>
              </div>
              <b>{money(amount)}</b>
            </div>
            {note.trim() && <p className="review-note">{note.trim()}</p>}
            <p>Paid by you · Split equally among {ids.length}</p>
            {group.map((m) => (
              <div className="review-row" key={m.id}>
                {m.name}
                {m.id === nest.me ? " (you)" : ""}
                <b>{money(shares[m.id])}</b>
              </div>
            ))}
            {feedback}
            <button
              className="primary confirm-split"
              disabled={!valid}
              onClick={async () => {
                if (!tag.id) return;
                if (
                  await post(
                    {
                      action: "expense",
                      merchant: { id: tag.id },
                      title: note.trim() || tag.name,
                      kind,
                      date,
                      participants: ids,
                      amount,
                    },
                    "Expense saved",
                  )
                )
                  cancel();
              }}
            >
              Save expense
            </button>
          </Sheet>
        )}
      </div>
    </Sheet>
  );
}
export function Workspace(p: Props) {
  const {
    nest,
    nests,
    members,
    days,
    month,
    tab,
    busy,
    go,
    open,
    post,
    ledger: { expenses, locked, transfers },
  } = p;
  const [collapsed, collapse] = useState(() => {
    try {
      return localStorage.getItem("hn-sidebar") === "compact";
    } catch {
      return false;
    }
  });
  function toggleSidebar() {
    collapse(!collapsed);
    try {
      localStorage.setItem("hn-sidebar", collapsed ? "expanded" : "compact");
    } catch {
      // The sidebar still works when browser storage is disabled.
    }
  }
  const [scope, setScope] = useState<SpendingScope>("Nest");
  const [trends, showTrends] = useState(false);
  const [adding, add] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [preferenceError, setPreferenceError] = useState(false);
  let preferred = "";
  try {
    preferred = localStorage.getItem("hn-default") || "";
  } catch {}
  const me = members.find((m) => m.id === nest.me)!;
  const name = (id: string) =>
    id === nest.me
      ? "You"
      : (members.find((m) => m.id === id)?.name ?? "Former resident");
  const paid = total(expenses, (e) => (e.payer === nest.me ? e.amount : 0)),
    share = total(expenses, (e) => e.shares[nest.me] ?? 0),
    spending = nestSpending(expenses);
  const net = balances(expenses),
    payments = locked ? transfers : estimatePayments(net, p.ledger.credits);
  const debtors = new Map(
    settlementGroups(transfers).map((group) => [group.from, group]),
  );
  const shareLabel = (e: Expense, id: string) =>
    locked && e.payer !== id && e.shares[id]
      ? name(id) + " · " + shareStatus(debtors.get(id), e.id)
      : name(id);
  const pending = payments.filter((t) => !t.paid);
  const due = pending.reduce(
    (a, t) =>
      a +
      (t.from === nest.me
        ? -outstanding(t)
        : t.to === nest.me
          ? outstanding(t)
          : 0),
    0,
  );
  const unlinked = members.some((m) => !m.linked && net.get(m.id));
  const counts = ["H", "A", "?"].map((c) => days.split(c).length - 1);
  const label = new Date(month + "-01T12:00Z").toLocaleDateString("en-IN", {
    year: "numeric",
    month: "long",
  });
  const canAdd =
    !locked &&
    me.start <= indiaToday() &&
    month + "-01" <= indiaToday() &&
    me.start <= lastDay(month) &&
    (!me.end || me.end >= month + "-01");
  const navigate = (t: Tab) => {
    if (adding && !confirm("Discard this expense draft?")) return;
    add(false);
    showTrends(false);
    go(t);
  };
  const invite = nest.isAdmin && (
    <button className="secondary" disabled={busy} onClick={() => open("add")}>
      <UserPlus size={17} />
      Invite housemate
    </button>
  );
  const addButton = canAdd && (
    <button
      className="primary"
      disabled={busy}
      onClick={() => {
        go("Expenses");
        add(true);
      }}
    >
      <Plus size={18} />
      Add expense
    </button>
  );
  const logo = (
    <button
      className="logo"
      onClick={() => navigate("Dashboard")}
      disabled={busy}
    >
      <Logo />
    </button>
  );
  const recentExpenses = (
    <section className="expense-list">
      <div className="bar">
        <h2>Recent expenses</h2>
        <button className="link" onClick={() => go("Expenses")}>
          View all <ArrowRight size={15} />
        </button>
      </div>
      {!expenses.length ? (
        <div className="empty">
          <ReceiptText />
          <h3>No expenses for {label}</h3>
          <p>
            {canAdd
              ? "Record a bill you paid to see how much each person shares."
              : "There are no entries for this month."}
          </p>
          {canAdd && (
            <button
              className="link"
              onClick={() => {
                go("Expenses");
                add(true);
              }}
            >
              <Plus size={16} />
              Add first expense
            </button>
          )}
        </div>
      ) : (
        expenses.slice(0, 4).map((e) => {
          const Icon =
            e.kind === "FOOD"
              ? Utensils
              : e.kind === "GROCERIES"
                ? ShoppingBasket
                : e.kind === "ELECTRICITY"
                  ? Zap
                  : e.kind === "WIFI"
                    ? Wifi
                    : ReceiptText;
          return (
            <details key={e.id}>
              <summary>
                {e.merchant ? (
                  <MerchantIcon tag={e.merchant} />
                ) : (
                  <span className="tile">
                    <Icon size={19} />
                  </span>
                )}
                <div>
                  <b>{e.title}</b>
                  <small>
                    {e.merchant ? e.merchant.name + " · " : ""}
                    {displayDate(e.date)} · {name(e.payer)} paid
                  </small>
                </div>
                <strong>{money(e.amount)}</strong>
                <ChevronDown size={15} />
              </summary>
              <div className="shares">
                <small>{categories[e.kind]} · Equal split</small>
                {Object.entries(e.shares).map(([id, amount]) => (
                  <div key={id} className="bar">
                    {shareLabel(e, id)}
                    <b>{money(amount)}</b>
                  </div>
                ))}
                {!locked && e.payer === nest.me && (
                  <button
                    className="remove"
                    disabled={busy}
                    onClick={() =>
                      confirm("Remove this expense and all its shares?") &&
                      void post(
                        { action: "removeExpense", expense: e.id },
                        "Expense removed",
                      )
                    }
                  >
                    <Trash2 size={15} />
                    Remove expense
                  </button>
                )}
              </div>
            </details>
          );
        })
      )}
    </section>
  );
  const summary = (
    <section className="summary" aria-label="Monthly balances">
      <div className="summary-metrics">
        <div>
          <small>
            <Wallet size={17} />
            {due < 0
              ? "You owe"
              : due > 0
                ? "You’re owed"
                : locked
                  ? "Settled"
                  : "Your balance"}
          </small>
          <strong>{expenses.length ? money(due) : "—"}</strong>
        </div>
        <div>
          <small>
            <ReceiptText size={17} />
            You paid
          </small>
          <strong>{money(paid)}</strong>
        </div>
        <div>
          <small>
            <ChartPie size={17} />
            Your share
          </small>
          <strong>{money(share)}</strong>
        </div>
        <div>
          <small>
            <House size={17} />
            Nest total
          </small>
          <strong>{money(spending.total)}</strong>
        </div>
      </div>
      <button onClick={() => go("Settlements")}>
        {locked
          ? "View settlements"
          : expenses.length
            ? "View estimate"
            : "Review balances"}{" "}
        <ArrowRight size={16} />
      </button>
      {p.art}
    </section>
  );
  return (
    <div className="workspace" data-compact={collapsed}>
      <div className="rail">
        <div className="rail-header">
          {logo}
          <button
            className="rail-toggle"
            aria-expanded={!collapsed}
            aria-controls="main-navigation"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={toggleSidebar}
          >
            {collapsed ? (
              <PanelLeftOpen size={20} />
            ) : (
              <PanelLeftClose size={20} />
            )}
          </button>
        </div>
        <nav id="main-navigation" aria-label="Main navigation">
          {tabs.map((t, i) => {
            const Icon = icons[i];
            return (
              <button
                disabled={busy}
                title={collapsed ? t : undefined}
                aria-current={!p.overlay && tab === t ? "page" : undefined}
                key={t}
                onClick={() => navigate(t)}
              >
                <span className="rail-icon" aria-hidden="true">
                  <Icon size={19} />
                </span>
                <span className="rail-label">{t}</span>
              </button>
            );
          })}
        </nav>
      </div>
      <div className="panel">
        <div className="top">
          <div className="frame">
            <div className="switch">
              <House size={18} />
              <img src="/icon.svg" width="24" height="24" alt="" />
              <span className="select-box">
                <select
                  aria-label="Change Nest"
                  value={nest.id}
                  disabled={busy || adding || !!p.overlay}
                  onChange={(e) => p.change(e.target.value)}
                >
                  {nests.map((s) => (
                    <option value={s.id} key={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </span>
            </div>
            <div className="month">
              <button
                aria-label="Previous month"
                disabled={busy || adding || !!p.overlay || month === "2000-01"}
                onClick={() => p.move(-1)}
              >
                <ChevronLeft size={17} />
              </button>
              <b>
                <span className="month-full">{label}</span>
                <span className="month-short">
                  {label.slice(0, 3)} {month.slice(0, 4)}
                </span>
              </b>
              <button
                aria-label="Next month"
                disabled={busy || adding || !!p.overlay || month === "2099-12"}
                onClick={() => p.move(1)}
              >
                <ChevronRight size={17} />
              </button>
            </div>
            <Profile
              photo={p.photo.src}
              name={me.name}
              role={nest.isAdmin ? "Nest admin" : "Resident"}
              busy={busy}
              signOut={() => {
                if (!adding || confirm("Discard this expense draft?"))
                  p.signOut();
              }}
            />
          </div>
        </div>
        <main className="frame" aria-busy={busy}>
          {!adding && p.feedback}
          {p.overlay || (
            <>
              <div
                className={
                  tab === "Expenses"
                    ? "page-title expense-heading"
                    : "page-title"
                }
              >
                <div>
                  <div className="chat-heading">
                    <h1>{tab === "Expenses" ? "Shared expenses" : tab}</h1>
                    {tab === "Dashboard" && (
                      <NestChat
                        key={nest.id + month}
                        stay={nest.id}
                        month={month}
                        name={nest.name}
                        disabled={busy}
                        refresh={p.refreshChat}
                      />
                    )}
                  </div>
                  <p>
                    {tab === "Dashboard"
                      ? "Your household overview"
                      : nest.name}{" "}
                    · {locked ? "Finalized" : label}
                  </p>
                </div>
                <div className="buttons">
                  {(tab === "Dashboard" || tab === "Housemates") && invite}
                  {tab === "Expenses" && !adding && (
                    <button
                      type="button"
                      className="secondary refresh-expenses"
                      aria-label="Refresh expenses"
                      title="Refresh expenses"
                      disabled={busy}
                      aria-busy={refreshing}
                      onClick={async () => {
                        setRefreshing(true);
                        try {
                          await p.refreshExpenses();
                        } finally {
                          setRefreshing(false);
                        }
                      }}
                    >
                      <RefreshCw size={17} aria-hidden="true" />
                      <span>Refresh</span>
                    </button>
                  )}
                  {(tab === "Dashboard" || tab === "Expenses") &&
                    !adding &&
                    addButton}
                </div>
              </div>
              {tab === "Dashboard" && (
                <>
                  {summary}
                  <Trends
                    me={nest.me}
                    scope={scope}
                    setScope={setScope}
                    compact
                    key={nest.id + month}
                    nest={nest.id}
                    month={month}
                    expenses={expenses}
                    name={name}
                    expand={() => {
                      go("Expenses");
                      showTrends(true);
                    }}
                  />
                  <div className="overview">
                    <div>
                      {recentExpenses}
                      <section className="strip">
                        <span className="tile">
                          <ArrowRightLeft size={20} />
                        </span>
                        <div>
                          <h3>Settlements</h3>
                          <small>
                            {locked
                              ? pending.length
                                ? pending.length + " payments pending"
                                : "All settled"
                              : expenses.length
                                ? "Estimated until the month is finalized"
                                : "No shared bills yet"}
                          </small>
                        </div>
                        <button
                          className="link"
                          onClick={() => go("Settlements")}
                        >
                          Review <ArrowRight size={15} />
                        </button>
                      </section>
                    </div>
                    <div>
                      <section>
                        <div className="bar">
                          <h2>My availability</h2>
                          <button
                            className="link"
                            onClick={() => go("Availability")}
                          >
                            {locked ? "View" : "Edit dates"}
                            <ArrowRight size={15} />
                          </button>
                        </div>
                        <div className="bands" aria-hidden="true">
                          {[...days].map((c, i) => (
                            <span key={i} className={c === "?" ? "U" : c} />
                          ))}
                        </div>
                        <div className="stats">
                          {["Home", "Away", "Unknown"].map((x, i) => (
                            <div key={x}>
                              <b>{counts[i]}</b>
                              <small>{x}</small>
                            </div>
                          ))}
                        </div>
                      </section>
                      <section>
                        <div className="bar">
                          <h2>Housemates</h2>
                          <button
                            className="link"
                            onClick={() => go("Housemates")}
                          >
                            View all <ArrowRight size={15} />
                          </button>
                        </div>
                        {members.slice(0, 4).map((m) => (
                          <div key={m.id} className="person">
                            <span>{m.name[0].toUpperCase()}</span>
                            <div>
                              <b>
                                {m.name}
                                {m.id === nest.me ? " (you)" : ""}
                              </b>
                              <small>
                                {m.role === "OWNER" ? "Owner" : "Member"}
                                {m.linked ? "" : " · Invite pending"}
                              </small>
                            </div>
                          </div>
                        ))}
                        {nest.isAdmin && members.length === 1 && (
                          <button
                            className="link first-friend"
                            onClick={() => open("add")}
                          >
                            <UserPlus size={16} />
                            Invite your first housemate
                          </button>
                        )}
                      </section>
                    </div>
                  </div>
                </>
              )}
              {tab === "Availability" && p.calendar}
              {tab === "Housemates" && p.housemates}
              {tab === "Expenses" && (
                <>
                  <div className="trend-switch expense-modes">
                    <button
                      aria-pressed={!trends}
                      onClick={() => showTrends(false)}
                    >
                      Transactions
                    </button>
                    <button
                      aria-pressed={trends}
                      onClick={() => showTrends(true)}
                    >
                      Spending
                    </button>
                  </div>
                  {trends && (
                    <Trends
                      me={nest.me}
                      scope={scope}
                      setScope={setScope}
                      key={nest.id + month}
                      nest={nest.id}
                      month={month}
                      expenses={expenses}
                      name={name}
                    />
                  )}
                  <div hidden={trends}>
                    <Expenses
                      key={nest.id + month + String(adding)}
                      expenses={expenses}
                      me={nest.me}
                      name={name}
                      busy={busy}
                      locked={locked}
                      shareLabel={shareLabel}
                      due={due}
                      paid={paid}
                      share={share}
                      balances={() => go("Settlements")}
                      post={post}
                    />
                  </div>
                  {adding && <Entry {...p} cancel={() => add(false)} />}
                </>
              )}
              {tab === "Settlements" && (
                <section className="settlements">
                  <Settlements
                    key={nest.id + month}
                    payments={payments}
                    expenses={expenses}
                    name={name}
                    locked={locked}
                    me={nest.me}
                    busy={busy}
                    period={label}
                    nest={nest.id}
                    months={p.ledger.outstandingMonths ?? []}
                    credits={p.ledger.credits ?? []}
                    settle={(data) => post(data, "Payment recorded")}
                  />
                  {!locked && expenses.length > 0 && (
                    <p className="info">
                      {unlinked
                        ? "Housemates with balances need to join before finalization."
                        : lastDay(month) > indiaToday()
                          ? "Finalization opens on " +
                            displayDate(lastDay(month)) +
                            "."
                          : nest.isAdmin
                            ? "Finalizing locks expenses and availability for everyone."
                            : "Your Nest admin can finalize the month."}
                    </p>
                  )}
                  {!locked &&
                    !!expenses.length &&
                    nest.isAdmin &&
                    !unlinked &&
                    lastDay(month) <= indiaToday() && (
                      <button
                        disabled={busy}
                        className="primary"
                        onClick={() =>
                          confirm(
                            "Finalize " +
                              label +
                              "? This permanently locks all expenses and dates for your Nest this month.",
                          ) &&
                          void post({ action: "finalize" }, "Month finalized")
                        }
                      >
                        Finalize month
                      </button>
                    )}
                </section>
              )}
              {tab === "Settings" && (
                <section className="settings">
                  <h2>Nest settings</h2>
                  {p.photo.editing && <PhotoEditor photo={p.photo} />}
                  {location.origin === "https://hissanest-dev.vercel.app" && (
                    <a href="/connected-apps">Connected apps</a>
                  )}
                  <div className="person">
                    <span>
                      {p.photo.src ? (
                        <img
                          className="account-photo"
                          src={p.photo.src}
                          alt=""
                        />
                      ) : (
                        me.name[0]
                      )}
                    </span>
                    <div>
                      <b>{me.name}</b>
                      <small>
                        {nest.isAdmin ? "Nest admin" : "Resident"} ·{" "}
                        {me.role === "OWNER" ? "Owner" : "Member"}
                      </small>
                    </div>
                    <EditPhoto photo={p.photo} busy={busy} />
                  </div>
                  <h3>{nest.name}</h3>
                  {preferenceError && (
                    <small role="alert">
                      This browser blocked saving your preference.
                    </small>
                  )}
                  {nests.length > 1 && (
                    <label>
                      Open this Nest after sign-in on this device
                      <span className="select-box">
                        <select
                          aria-label="Default Nest"
                          defaultValue={
                            nests.some((s) => s.id === preferred)
                              ? preferred
                              : ""
                          }
                          onChange={(e) => {
                            try {
                              localStorage.setItem(
                                "hn-default",
                                e.target.value,
                              );
                              setPreferenceError(false);
                            } catch {
                              setPreferenceError(true);
                            }
                          }}
                        >
                          <option value="">First alphabetically</option>
                          {nests.map((s) => (
                            <option value={s.id} key={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </span>
                    </label>
                  )}
                  <p>{nest.locality} · INR · India Standard Time</p>
                  <p>
                    Rent, society maintenance, electricity, Wi-Fi, maid and cook
                    costs are split equally among owners on the bill date, even
                    while away. Choose participants for other purchases.
                  </p>
                  <div className="buttons">
                    <button
                      className="secondary"
                      onClick={() => open("create")}
                    >
                      <Plus size={16} />
                      New Nest
                    </button>
                    <button className="secondary" onClick={() => open("join")}>
                      Join Nest
                    </button>
                  </div>
                  {p.recovery}
                </section>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
