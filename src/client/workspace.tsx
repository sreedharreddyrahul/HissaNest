import {
  dueLabel,
  inBillingWindow,
  mask,
  useBills,
  BillDialog,
  BillsPage,
  type Bills,
} from "./bills.tsx";
import { ListSkeleton } from "./skeletons.tsx";
import { CalendarSync, LayoutGrid, X } from "lucide-react";
import { PageProgress, PageActivity, Spinner } from "./loading.tsx";
import { SalaryPicker } from "./salary-picker.tsx";
import { Alerts } from "./alerts.tsx";
import { StaffPage } from "./staff.tsx";
import { useBudgets, BudgetReview, type BudgetModel } from "./budgets.tsx";
import { Avatar, Button, Card, EmptyState, RoleBadge, Row } from "./ui.tsx";
import { AvailabilitySummary } from "./availability-summary.tsx";
import { SettingsPage } from "./settings.tsx";
import { NestChat } from "./chat.tsx";
import { type Photo } from "./profile-photo.tsx";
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
import {
  useEffect,
  useMemo,
  useContext,
  useState,
  type ReactNode,
} from "react";
import {
  House,
  BriefcaseBusiness,
  LayoutDashboard,
  LogOut,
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

import { roleLabel } from "../domain/roles.ts";
export const tabs = [
  "Dashboard",
  "Expenses",
  "Recurring bills",
  "Availability",
  "Nestmates",
  "Nest Staff",
  "Settlements",
  "Settings",
] as const;
export type Tab = (typeof tabs)[number];
const moreTabs: readonly Tab[] = [
  "Availability",
  "Nestmates",
  "Nest Staff",
  "Settings",
];
const icons = [
  LayoutDashboard,
  ReceiptText,
  CalendarSync,
  CalendarDays,
  Users,
  BriefcaseBusiness,
  ArrowRightLeft,
  Settings,
];
function Metric({
  icon: Icon,
  balance,
  label,
  value,
}: {
  icon: typeof Wallet;
  balance?: number;
  label: string;
  value: string;
}) {
  return (
    <div>
      <small>
        <Icon size={17} aria-hidden />
        {label}
      </small>
      <strong
        className={
          balance
            ? balance < 0
              ? "text-negative"
              : "text-positive"
            : undefined
        }
      >
        {value}
      </strong>
    </div>
  );
}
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
  refreshExpenses: (silent?: boolean) => Promise<void>;
  go: (t: Tab) => void;
  open: (form: string) => void;
  change: (id: string) => void;
  move: (n: number) => void;
  signOut: () => void;
  post: (data: LedgerCommand, message: string) => Promise<boolean>;
  recovery: ReactNode;
  calendar: ReactNode;
  nestmates: ReactNode;
  art: ReactNode;
  feedback: ReactNode;
  overlay?: ReactNode;
};
function Entry({
  bills,
  budgets,
  initial,
  refreshExpenses,
  members: residents,
  nest,
  month,
  busy,
  post,
  ledger,
  feedback,
  cancel,
}: Pick<
  Props,
  | "members"
  | "nest"
  | "month"
  | "busy"
  | "post"
  | "ledger"
  | "feedback"
  | "refreshExpenses"
> & {
  budgets: BudgetModel;
  bills: Bills;
  initial?: Expense;
  cancel: () => void;
}) {
  const members = ledger.splitParticipants ?? residents;
  const [tag, chooseTag] = useState<Tag>(
    initial?.merchant?.id
      ? { ...initial.merchant, suggestedKind: initial.kind }
      : null,
  );
  const residentEntry =
    !initial &&
    !ledger.splitParticipants &&
    residents.find((m) => m.id === nest.me)?.role !== "GUEST";
  const kind = tag?.suggestedKind;
  const fixedSplit = !!kind && fixed(kind);
  const [note, setNote] = useState(initial?.title ?? ""),
    [query, search] = useState(""),
    [review, showReview] = useState(false),
    [value, set] = useState(initial ? String(initial.amount / 100) : ""),
    [selected, pick] = useState<string[]>(
      initial ? Object.keys(initial.shares) : [nest.me],
    );
  const max = [indiaToday(), lastDay(month)].sort()[0];
  const [date, choose] = useState(initial?.date ?? max);
  const amount = Math.round(Number(value) * 100);
  const eligible = members.filter(
    (m) => m.start <= date && (!m.end || m.end >= date),
  );
  const group = eligible.filter((m) =>
    fixedSplit ? m.role !== "GUEST" : selected.includes(m.id),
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
  const [services, showBills] = useState<NonNullable<Tag>[]>();
  const [oneOff, showOneOff] = useState(false);
  if (services) {
    const label = oneOff ? "One-off bill" : "Recurring bills";
    const close = () => showBills(undefined);
    const outstanding = bills.rows.filter(
      (o) =>
        !o.payment &&
        (o.period < bills.month || inBillingWindow(o, bills.month)),
    );
    return (
      <Sheet label={label} close={close}>
        <Row>
          <h2>{label}</h2>
          <button aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </Row>
        {oneOff ? (
          <>
            <p className="text-muted text-body">
              Choose a service for this expense only.
            </p>
            <div className="merchant-options">
              {services.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    chooseTag(t);
                    close();
                  }}
                >
                  <MerchantIcon tag={t} />
                  {t.name}
                </button>
              ))}
            </div>
            {residentEntry && (
              <Button variant="link" onClick={() => showOneOff(false)}>
                ← Recurring bills
              </Button>
            )}
          </>
        ) : (
          <div className="grid gap-4">
            {bills.failed ? (
              <Button variant="secondary" onClick={bills.reload}>
                Couldn’t load bills · Retry
              </Button>
            ) : bills.loading ? (
              <ListSkeleton label="Loading bills" />
            ) : outstanding.length ? (
              <div className="divide-y divide-line max-h-[48dvh] overflow-auto">
                {outstanding.map((o) => (
                  <button
                    key={o.bill + o.period}
                    className="w-full flex items-center justify-between text-left gap-3 py-4 hover:bg-brand-soft"
                    onClick={() => {
                      cancel();
                      bills.inspect(o);
                    }}
                  >
                    <span className="grid gap-1 min-w-0 wrap-anywhere">
                      <strong>
                        {o.profile.name}
                        {mask(o.profile.account)}
                      </strong>
                      <span className="text-muted text-[13px]">
                        {o.period.slice(0, 7)} · {dueLabel(o.due)}
                      </span>
                    </span>
                    <span className="grid gap-1 text-right shrink-0">
                      <strong>
                        {o.amount ? money(o.amount) : "Amount pending"}
                      </strong>
                      <span className="text-brand text-[13px]">
                        {o.amount ? "Mark as paid" : "Enter bill"}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-muted text-body">
                No outstanding bills through {month}.
              </p>
            )}
            {nest.isAdmin && (
              <Button
                onClick={() => {
                  cancel();
                  bills.show({ mode: "Add bill" });
                }}
              >
                Add new bill
              </Button>
            )}
            <Button variant="secondary" onClick={() => showOneOff(true)}>
              One-off bill
            </Button>
          </div>
        )}
      </Sheet>
    );
  }
  if (residentEntry && tag?.id === "staff-salary")
    return (
      <SalaryPicker
        nest={nest}
        ledger={ledger}
        month={month + "-01"}
        close={() => chooseTag(null)}
        done={() => {
          cancel();
          void refreshExpenses();
        }}
      />
    );
  return (
    <Sheet
      label={initial ? "Edit expense" : "Add expense"}
      close={cancel}
      busy={busy}
    >
      <div className="entry">
        <Row>
          <h2>{initial ? "Edit expense" : "Add expense"}</h2>
          <button onClick={cancel} disabled={busy}>
            Cancel
          </button>
        </Row>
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
            onBills={
              initial
                ? undefined
                : (items) => {
                    showOneOff(!residentEntry);
                    showBills(items);
                  }
            }
            allowSalary={residentEntry}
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
              initial={initial?.date ?? max}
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
              {fixedSplit
                ? "Shared by " +
                  ids.length +
                  (ids.length === 1 ? " resident" : " residents")
                : "Split equally · " + ids.length + " of " + eligible.length}
            </h3>
            {!fixedSplit && (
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
          {kind && (
            <p>
              {fixedSplit
                ? categories[kind] +
                  " is a common bill. The admin and members on the expense date split it equally, even when away. Guests are excluded."
                : "Choose who shares this expense, including any guests. Calendar marks don’t change your selection."}
            </p>
          )}
          {!fixedSplit && eligible.length > 6 && (
            <input
              aria-label="Search people"
              placeholder="Search people"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          )}
          <div className="split-members">
            {(fixedSplit
              ? group
              : eligible.filter((m) =>
                  m.name.toLowerCase().includes(query.trim().toLowerCase()),
                )
            ).map((m) => (
              <label key={m.id} className="participant">
                <Avatar small name={m.name} />
                {m.name}
                {m.id === nest.me ? " (you)" : ""}
                <b>{ids.includes(m.id) ? money(shares[m.id]) : "—"}</b>
                {!fixedSplit && (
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
            <small>Choose a date when you were part of this Nest.</small>
          ) : !ids.length ? (
            <small>
              {fixedSplit
                ? "No eligible residents on this date."
                : "Choose at least one person."}
            </small>
          ) : amount > 0 && amount < ids.length ? (
            <small>Each share must be at least one paisa.</small>
          ) : null}
          {!fixedSplit &&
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
            <Button disabled={!valid}>Review split</Button>
          </div>
        </form>
        {review && tag?.id && kind && (
          <Sheet
            label="Review split"
            busy={busy}
            close={() => showReview(false)}
          >
            <Row>
              <h2>Review split</h2>
              <button disabled={busy} onClick={() => showReview(false)}>
                Back
              </button>
            </Row>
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
            <BudgetReview
              data={budgets.data}
              expenses={ledger.expenses}
              me={nest.me}
              bill={{ amount, shares }}
              original={initial}
            />
            {feedback}
            <Button
              className="confirm-split"
              loading={busy && "Saving…"}
              disabled={!valid}
              onClick={async () => {
                if (!tag.id) return;
                if (
                  await post(
                    {
                      action: "expense",
                      editId: initial?.id,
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
            </Button>
          </Sheet>
        )}
      </div>
    </Sheet>
  );
}
export function Workspace(p: Props) {
  const operation = useContext(PageActivity);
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
  const [allMonth, setAllMonth] = useState<string>();
  const [adding, add] = useState<boolean | Expense>(false);
  const [refreshing, setRefreshing] = useState(false);
  const me = members.find((m) => m.id === nest.me)!;
  const guest = me.role === "GUEST";
  const bills = useBills(
    nest,
    !guest && (tab === "Expenses" || tab === "Recurring bills"),
    month + "-01",
    p.ledger.revision,
    () => p.refreshExpenses(true),
  );
  const budgets = useBudgets(
    nest.id,
    month,
    expenses,
    me.role === "ADMIN",
    locked,
    guest,
  );
  const name = (id: string) =>
    id === nest.me
      ? "You"
      : (members.find((m) => m.id === id)?.name ??
        p.ledger.relatedNames?.[id] ??
        "Former resident");
  const { paid, share, allExpenses, shared, net, payments, debtors } =
    useMemo(() => {
      const paid = total(expenses, (e) => (e.payer === nest.me ? e.amount : 0)),
        share = total(expenses, (e) => e.shares[nest.me] ?? 0),
        allExpenses = total(expenses, (e) => e.amount),
        shared = nestSpending(expenses).total;
      const net = balances(expenses),
        payments = locked
          ? transfers
          : (p.ledger.personalEstimate ??
            estimatePayments(net, p.ledger.credits));
      const debtors = new Map(
        settlementGroups(transfers).map((group) => [group.from, group]),
      );
      return { paid, share, allExpenses, shared, net, payments, debtors };
    }, [expenses, nest.me, locked, transfers, p.ledger]);
  const shareLabel = (e: Expense, id: string) =>
    locked && (!guest || id === nest.me) && e.payer !== id && e.shares[id]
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
  const signOut = () => {
    if (!adding || confirm("Discard this expense draft?")) p.signOut();
  };
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => {
    if (!moreOpen) return;
    const phone = window.matchMedia("(max-width: 720px)");
    const close = () => setMoreOpen(false);
    phone.addEventListener("change", close);
    return () => phone.removeEventListener("change", close);
  }, [moreOpen]);
  const navigate = (t: Tab) => {
    if (adding && !confirm("Discard this expense draft?")) return;
    setMoreOpen(false);
    add(false);
    setAllMonth(undefined);
    go(t);
  };
  const invite = nest.isAdmin && (
    <Button variant="secondary" disabled={busy} onClick={() => open("add")}>
      <UserPlus size={17} />
      Invite to Nest
    </Button>
  );
  const addButton = canAdd && (
    <Button
      disabled={busy}
      onClick={() => {
        go("Expenses");
        add(true);
      }}
    >
      <Plus size={18} />
      Add expense
    </Button>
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
    <Card className="flex flex-1 flex-col">
      <Row>
        <h2>Recent expenses</h2>
        <Button
          variant="link"
          onClick={() => {
            setAllMonth(nest.id + month);
            go("Expenses");
          }}
        >
          View all <ArrowRight size={15} />
        </Button>
      </Row>
      {!expenses.length ? (
        <EmptyState>
          <ReceiptText />
          <h3>No expenses for {label}</h3>
          <p>
            {canAdd
              ? "Record a bill you paid to see how much each person shares."
              : "There are no entries for this month."}
          </p>
          {canAdd && (
            <Button
              variant="link"
              onClick={() => {
                go("Expenses");
                add(true);
              }}
            >
              <Plus size={16} />
              Add first expense
            </Button>
          )}
        </EmptyState>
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
                  <Row key={id}>
                    {shareLabel(e, id)}
                    <b>{money(amount)}</b>
                  </Row>
                ))}
                {!locked && e.payer === nest.me && (
                  <Button
                    variant="remove"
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
                  </Button>
                )}
              </div>
            </details>
          );
        })
      )}
    </Card>
  );
  const summary = (
    <section className="summary" aria-label="Monthly balances">
      <div className="summary-metrics">
        <Metric
          icon={Wallet}
          balance={due}
          label={
            due < 0
              ? "You owe"
              : due > 0
                ? "You’re owed"
                : locked
                  ? "Settled"
                  : "Your balance"
          }
          value={expenses.length ? money(due) : "—"}
        />
        <Metric icon={ReceiptText} label="Paid by me" value={money(paid)} />
        <Metric icon={ChartPie} label="My share" value={money(share)} />
        {!guest && (
          <Metric icon={House} label="Nest total" value={money(shared)} />
        )}
      </div>
      {!guest && expenses.length > 0 && (
        <div className="expense-composition">
          <span>
            All expenses <b>{money(allExpenses)}</b>
          </span>
          <span>
            Includes <b>{money(allExpenses - shared)}</b> in single-person
            splits
          </span>
        </div>
      )}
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
    <div className="workspace content-arrival" data-compact={collapsed}>
      <div className="rail fixed z-5 flex flex-col bg-surface">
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
        <nav
          id="main-navigation"
          data-guest={guest}
          aria-label="Main navigation"
        >
          {tabs.map((t, i) => {
            if (
              guest &&
              (t === "Nestmates" ||
                t === "Nest Staff" ||
                t === "Recurring bills")
            )
              return null;
            const Icon = icons[i];
            return (
              <button
                disabled={busy}
                data-overflow={(!guest && moreTabs.includes(t)) || undefined}
                aria-label={t}
                title={collapsed ? t : undefined}
                aria-current={!p.overlay && tab === t ? "page" : undefined}
                key={t}
                onClick={() => navigate(t)}
              >
                <span
                  className="rail-icon grid flex-none place-items-center"
                  aria-hidden="true"
                >
                  <Icon size={19} />
                </span>
                <span className="rail-label">
                  {t === "Recurring bills" ? (
                    <>
                      <span className="desktop:inline hidden">
                        Recurring bills
                      </span>
                      <span className="desktop:hidden">Bills</span>
                    </>
                  ) : (
                    t
                  )}
                </span>
              </button>
            );
          })}
          {!guest && (
            <button
              type="button"
              className="rail-more"
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              aria-current={
                !p.overlay && moreTabs.includes(tab) ? "true" : undefined
              }
              disabled={busy}
              onClick={() => setMoreOpen(true)}
            >
              <LayoutGrid size={19} aria-hidden />
              More
            </button>
          )}
        </nav>
        {moreOpen && !guest && (
          <Sheet label="More pages" close={() => setMoreOpen(false)}>
            <Row>
              <h2>More pages</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setMoreOpen(false)}
              >
                <X size={20} />
              </button>
            </Row>
            <div className="grid gap-1">
              {moreTabs.map((t) => {
                const Icon = icons[tabs.indexOf(t)];
                return (
                  <button
                    key={t}
                    type="button"
                    aria-current={tab === t ? "page" : undefined}
                    disabled={busy}
                    onClick={() => navigate(t)}
                    className="flex min-h-12 items-center justify-start! gap-3 rounded-xl px-3 text-body hover:bg-brand-soft aria-[current=page]:bg-brand-soft aria-[current=page]:text-brand"
                  >
                    <Icon aria-hidden size={19} />
                    {t}
                  </button>
                );
              })}
            </div>
          </Sheet>
        )}

        <div
          className={`hidden desktop:flex shrink-0 items-center gap-1 border-0 border-t border-solid border-line pt-3 ${collapsed ? "flex-col" : ""}`}
        >
          <button
            type="button"
            aria-label={"Profile for " + me.name}
            title={me.name + " · " + roleLabel[me.role]}
            disabled={busy}
            onClick={() => navigate("Settings")}
            className={`flex min-w-0 items-center gap-2.5 rounded-xl p-1 hover:bg-brand-soft ${collapsed ? "" : "flex-1 justify-start"}`}
          >
            <Avatar name={me.name} src={p.photo.src} />
            {!collapsed && (
              <span className="min-w-0 text-left text-body">
                <span className="block truncate">{me.name}</span>
                <small className="font-normal">{roleLabel[me.role]}</small>
              </span>
            )}
          </button>
          <button
            type="button"
            aria-label="Sign out"
            disabled={busy}
            onClick={signOut}
            className="group relative grid size-10 shrink-0 place-items-center rounded-control text-muted hover:bg-rose-50 hover:text-negative"
          >
            {operation === "signOut" ? (
              <Spinner />
            ) : (
              <LogOut size={19} aria-hidden />
            )}
            <span
              aria-hidden="true"
              className={`pointer-events-none invisible absolute z-10 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-caption font-medium text-white shadow-float group-hover:visible group-focus-visible:visible ${collapsed ? "left-full ml-2 top-1/2 -translate-y-1/2" : "bottom-full mb-2 right-0"}`}
            >
              Sign out
            </span>
          </button>
        </div>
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
                  disabled={busy || !!adding || !!p.overlay}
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
            <div className="month tabular-nums">
              <button
                aria-label="Previous month"
                disabled={
                  busy || !!adding || !!p.overlay || month === "2000-01"
                }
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
                disabled={
                  busy || !!adding || !!p.overlay || month === "2099-12"
                }
                onClick={() => p.move(1)}
              >
                <ChevronRight size={17} />
              </button>
            </div>
            {!guest && (
              <Alerts
                onBill={(a) => {
                  go("Recurring bills");
                  bills.select(a);
                }}
                key={nest.id}
                nest={nest}
                refresh={() => p.refreshExpenses(true)}
                disabled={busy || !!adding || !!p.overlay}
              />
            )}
            <Profile
              photo={p.photo.src}
              name={me.name}
              role={roleLabel[me.role]}
              busy={busy}
              signOut={signOut}
            />
          </div>
        </div>
        <PageProgress />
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
                  <div className="flex items-center gap-3.5 flex-wrap max-[540px]:justify-between max-[540px]:gap-1.5">
                    <h1>
                      {tab === "Expenses"
                        ? guest
                          ? "Your expenses"
                          : "Expenses"
                        : tab}
                    </h1>
                    {!guest && tab === "Dashboard" && (
                      <NestChat
                        key={nest.id + month}
                        stay={nest.id}
                        month={month}
                        name={nest.name}
                        disabled={busy}
                      />
                    )}
                  </div>
                  <p>
                    {tab === "Dashboard"
                      ? guest
                        ? "Your transactions only"
                        : "Your Nest overview"
                      : nest.name}{" "}
                    · {locked ? "Finalized" : label}
                  </p>
                </div>
                <div className="buttons">
                  {(tab === "Dashboard" || tab === "Nestmates") && invite}
                  {!guest && tab === "Expenses" && !adding && (
                    <Button
                      className="min-[901px]:hidden!"
                      variant="secondary"
                      onClick={() => navigate("Recurring bills")}
                    >
                      Bills
                    </Button>
                  )}
                  {tab === "Expenses" && !adding && (
                    <Button
                      type="button"
                      variant="secondary"
                      className="refresh-expenses"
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
                    </Button>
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
                    budgets={budgets}
                    guest={guest}
                    me={nest.me}
                    scope={scope}
                    setScope={setScope}
                    key={nest.id + month}
                    nest={nest.id}
                    month={month}
                    expenses={expenses}
                  />
                  <div className="overview">
                    <div>
                      {recentExpenses}
                      <Card className="strip">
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
                        <Button
                          variant="link"
                          onClick={() => go("Settlements")}
                        >
                          Review <ArrowRight size={15} />
                        </Button>
                      </Card>
                    </div>
                    <div>
                      <Card>
                        <Row>
                          <h2>My availability</h2>
                          {locked && (
                            <Button
                              variant="link"
                              onClick={() => go("Availability")}
                            >
                              View <ArrowRight size={15} />
                            </Button>
                          )}
                        </Row>
                        <AvailabilitySummary days={days} />
                      </Card>
                      {!guest && (
                        <Card>
                          <Row>
                            <h2>Nestmates</h2>
                            <Button
                              variant="link"
                              onClick={() => go("Nestmates")}
                            >
                              View all <ArrowRight size={15} />
                            </Button>
                          </Row>
                          {members.slice(0, 4).map((m) => (
                            <div key={m.id} className="person">
                              <Avatar name={m.name} />
                              <div>
                                <b>
                                  {m.name}
                                  {m.id === nest.me ? " (you)" : ""}
                                </b>
                                <small>
                                  <RoleBadge role={m.role} />
                                  {m.linked ? "" : " · Invite pending"}
                                </small>
                              </div>
                            </div>
                          ))}
                          {nest.isAdmin && members.length === 1 && (
                            <Button
                              variant="link"
                              className="first-friend"
                              onClick={() => open("add")}
                            >
                              <UserPlus size={16} />
                              Invite someone to your Nest
                            </Button>
                          )}
                        </Card>
                      )}
                    </div>
                  </div>
                </>
              )}
              {!guest && tab === "Recurring bills" && (
                <BillsPage model={bills} back={() => navigate("Expenses")} />
              )}
              {!guest && <BillDialog model={bills} />}
              {tab === "Availability" && p.calendar}
              {!guest && tab === "Nestmates" && p.nestmates}
              {!guest && tab === "Nest Staff" && (
                <StaffPage
                  key={nest.id + month}
                  nest={nest}
                  month={month + "-01"}
                  ledger={p.ledger}
                  refresh={p.refreshExpenses}
                />
              )}
              {tab === "Expenses" && (
                <>
                  <Expenses
                    bills={bills}
                    nest={nest}
                    month={month + "-01"}
                    revision={p.ledger.revision}
                    guest={guest}
                    initialAll={allMonth === nest.id + month}
                    onEdit={add}
                    key={nest.id + month + String(adding)}
                    expenses={expenses}
                    me={nest.me}
                    name={name}
                    busy={busy}
                    locked={locked}
                    shareLabel={shareLabel}
                    post={post}
                  />
                  {adding && (
                    <Entry
                      bills={bills}
                      budgets={budgets}
                      initial={typeof adding === "object" ? adding : undefined}
                      {...p}
                      cancel={() => add(false)}
                    />
                  )}
                </>
              )}
              {tab === "Settlements" && (
                <Settlements
                  guest={guest}
                  key={nest.id + month}
                  payments={payments}
                  expenses={expenses}
                  name={name}
                  locked={locked}
                  me={nest.me}
                  busy={busy}
                  period={label}
                  month={month + "-01"}
                  nest={nest.id}
                  months={p.ledger.outstandingMonths ?? []}
                  credits={p.ledger.credits ?? []}
                  settle={(data) => post(data, "Payment recorded")}
                  notice={
                    guest || locked || !expenses.length
                      ? undefined
                      : unlinked
                        ? "People with balances need to join before finalization."
                        : lastDay(month) > indiaToday()
                          ? "Finalization opens on " +
                            displayDate(lastDay(month)) +
                            "."
                          : nest.isAdmin
                            ? "Finalizing permanently locks expenses and availability for everyone."
                            : "Your Nest admin can finalize the month."
                  }
                  finalize={
                    !guest &&
                    !locked &&
                    expenses.length &&
                    nest.isAdmin &&
                    !unlinked &&
                    lastDay(month) <= indiaToday()
                      ? () => {
                          if (
                            confirm(
                              "Finalize " +
                                label +
                                "? This permanently locks all expenses and dates for your Nest this month.",
                            )
                          )
                            void post(
                              { action: "finalize" },
                              "Month finalized",
                            );
                        }
                      : undefined
                  }
                />
              )}
              {tab === "Settings" && (
                <SettingsPage
                  nest={nest}
                  nests={nests}
                  me={me}
                  photo={p.photo}
                  busy={busy}
                  budgets={budgets}
                  monthLabel={label}
                  open={open}
                  recovery={p.recovery}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
