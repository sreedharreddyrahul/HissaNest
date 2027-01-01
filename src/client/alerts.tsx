import { LazySection } from "./lazy-section.tsx";
import { dueLabel } from "./bills.tsx";
import type { BillAlert } from "../contracts/bills.ts";
import { displayDate } from "../shared/dates.ts";
type Alert = BillAlert | SalaryAlert;
import { AlertSkeleton, DetailSkeleton } from "./skeletons.tsx";
import { Spinner } from "./loading.tsx";
import { lazy, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock3,
  X,
} from "lucide-react";
import type { Nest, View } from "../contracts/nest.ts";
import type { Staff, SalaryAlert } from "../contracts/staff.ts";
import { statement } from "../domain/staff.ts";
import { api } from "./api.ts";
import { Sheet } from "./merchants.tsx";
import { money } from "./money.ts";
import { Avatar } from "./ui.tsx";

const PaymentForm = lazy(() =>
  import("./staff-forms.tsx").then((m) => ({ default: m.PaymentForm })),
);

const key = (a: Alert) =>
  a.kind + (a.kind === "salary" ? a.staff : a.bill) + a.period;
const monthLabel = (m: string) =>
  new Date(m).toLocaleString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

export function Alerts({
  onBill,
  nest,
  refresh,
  disabled,
}: {
  onBill: (a: BillAlert) => void;
  nest: Nest;
  refresh: () => Promise<void>;
  disabled: boolean;
}) {
  const stay = nest.id;
  const [open, show] = useState(false),
    [tab, select] = useState<"Active" | "Resolved">("Active");
  const [rows, set] = useState<Alert[] | null>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const [payment, pay] = useState<{
    person: Staff;
    month: string;
    ledger: View;
  }>();
  const [notice, notify] = useState("");
  const [attempt, retry] = useState(0);
  const [count, setCount] = useState(0);
  const openRef = useRef(open);
  openRef.current = open;
  const activeRef = useRef<Set<string> | undefined>(undefined);
  const lastFocusRef = useRef(0);
  const loadRef = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    set(undefined);
    setCount(0);
    activeRef.current = undefined;
    lastFocusRef.current = Date.now();
    let seq = 0;
    let controller: AbortController | undefined;
    const load = () => {
      controller?.abort();
      controller = new AbortController();
      const request = ++seq;
      if (!openRef.current) {
        api({ action: "getAlertCount", stay }, controller.signal)
          .then(({ count }) => {
            if (request === seq) setCount(count);
          })
          .catch(() => {});
        return;
      }
      set((rows) => (rows === null ? undefined : rows));
      api({ action: "listAlerts", stay }, controller.signal)
        .then((list) => {
          if (request !== seq) return;
          const done = list.find(
            (a) => a.resolved && activeRef.current?.has(key(a)),
          );
          if (done)
            notify(
              done.name +
                " · " +
                monthLabel(done.period) +
                (done.kind === "bill"
                  ? " bill paid in full"
                  : " salary paid in full"),
            );
          activeRef.current = new Set(list.filter((a) => !a.resolved).map(key));
          const activeCount = activeRef.current.size;
          setCount(activeCount);
          set(list);
        })
        .catch(() => {
          if (request === seq) set(null);
        });
    };
    loadRef.current = load;
    const onFocus = () => {
      if (
        document.hidden ||
        (!openRef.current && Date.now() - lastFocusRef.current < 30000)
      )
        return;
      lastFocusRef.current = Date.now();
      load();
    };
    const poll = () => {
      if (!document.hidden) load();
    };
    load();
    window.addEventListener("focus", onFocus);
    window.addEventListener("nest-alerts-changed", load);
    const timer = setInterval(poll, 60000);
    return () => {
      seq++;
      controller?.abort();
      loadRef.current = undefined;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("nest-alerts-changed", load);
    };
  }, [stay]);
  useEffect(() => {
    if (open) loadRef.current?.();
  }, [open, attempt]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => notify(""), 3500);
    return () => clearTimeout(t);
  }, [notice]);
  const visible = rows?.filter((a) => a.resolved === (tab === "Resolved"));
  function close() {
    show(false);
    pay(undefined);
    warn("");
  }
  function finish() {
    close();
    void refresh();
  }
  const [preparing, prepareKey] = useState("");
  async function prepare(a: SalaryAlert) {
    if (busy) return;
    prepareKey(key(a));
    wait(true);
    warn("");
    try {
      const [people, ledger] = await Promise.all([
        api({ action: "staffList", stay, month: a.period }),
        api({ action: "read", stay, month: a.period }),
      ]);
      const person = people.find((p) => p.id === a.staff);
      if (!person || statement(person, a.period).pending !== a.pending) {
        retry((n) => n + 1);
        warn("Salary changed. Review the updated alerts.");
        return;
      }
      pay({ person, ledger, month: a.period });
    } catch {
      warn("Unable to load this salary. Please try again.");
    } finally {
      prepareKey("");
      wait(false);
    }
  }
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        aria-label={`Alerts, ${count} active`}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="relative grid place-items-center size-9 shrink-0 rounded-full bg-brand-soft hover:bg-brand hover:text-white text-brand"
        onClick={() => {
          select("Active");
          show(true);
          retry((n) => n + 1);
        }}
      >
        <Bell size={20} />
        {count > 0 && (
          <span className="absolute -top-1 -right-1 grid place-items-center rounded-full text-white bg-brand text-[11px] h-4.5 min-w-4.5 px-1 ring-2 ring-surface">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>
      {notice && (
        <div
          role="status"
          className="fixed inset-x-4 top-20 mx-auto max-w-sm rounded-xl p-3 bg-ink text-white text-center shadow-lg"
        >
          {notice}
        </div>
      )}
      {open && (
        <Sheet
          tray
          busy={busy}
          label={payment ? "Record payment" : "Alerts"}
          close={close}
        >
          <header className="shrink-0 border-b border-line px-5 sm:px-6">
            <div className="flex items-center gap-3 py-4">
              {payment && (
                <button
                  aria-label="Back to alerts"
                  disabled={busy}
                  className="size-9 rounded-full hover:bg-brand-soft"
                  onClick={() => {
                    pay(undefined);
                    warn("");
                  }}
                >
                  <ArrowLeft size={19} />
                </button>
              )}
              <h2 className="m-0 text-xl">
                {payment ? "Record payment" : "Alerts"}
              </h2>
              <button
                aria-label="Close"
                onClick={close}
                disabled={busy}
                className="ml-auto size-9 rounded-full bg-canvas text-muted hover:bg-brand-soft"
              >
                <X size={18} />
              </button>
            </div>
            {!payment && (
              <div
                role="group"
                aria-label="Alert status"
                className="flex gap-6"
              >
                {(["Active", "Resolved"] as const).map((t) => (
                  <button
                    key={t}
                    aria-label={t}
                    aria-pressed={tab === t}
                    disabled={busy}
                    onClick={() => {
                      select(t);
                      warn("");
                    }}
                    className="flex items-center gap-2 text-body text-muted aria-pressed:text-brand not-focus-visible:outline-none border-b-2 border-transparent aria-pressed:border-brand pb-3 pt-1"
                  >
                    {t}
                    {rows && (
                      <span
                        aria-hidden="true"
                        className={`rounded-full text-caption px-1.5 min-w-5 leading-5 ${tab === t ? "bg-brand-soft" : "bg-canvas"}`}
                      >
                        {
                          rows.filter((a) => a.resolved === (t === "Resolved"))
                            .length
                        }
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </header>
          {error && (
            <p className="mx-5 text-negative" role="alert">
              {error}
            </p>
          )}
          <div
            className="min-h-0 overflow-y-auto overscroll-contain"
            key={payment ? "pay" : tab}
          >
            {payment ? (
              <fieldset
                disabled={busy}
                className="min-w-0 m-0 p-5 sm:p-6 border-0"
              >
                <p className="text-muted mt-0 mb-4 wrap-anywhere">
                  {payment.person.profile.name} · {monthLabel(payment.month)}
                </p>
                <LazySection
                  fallback={<DetailSkeleton label="Opening payment form…" />}
                >
                  <PaymentForm
                    {...payment}
                    nest={nest}
                    linked={finish}
                    submit={async (b) => {
                      wait(true);
                      warn("");
                      try {
                        await api(b);
                        finish();
                      } catch (e) {
                        warn(
                          e instanceof Error
                            ? e.message
                            : "Unable to save payment.",
                        );
                      } finally {
                        wait(false);
                      }
                    }}
                  />
                </LazySection>
              </fieldset>
            ) : rows === undefined ? (
              <AlertSkeleton />
            ) : !visible ? (
              <button className="p-5" onClick={() => retry((n) => n + 1)}>
                Unable to load alerts. Retry
              </button>
            ) : !visible.length ? (
              <div className="grid justify-items-center text-center px-6 py-16 gap-2">
                <span className="grid place-items-center size-14 rounded-full bg-brand-soft text-brand mb-2">
                  <CheckCircle2 size={26} />
                </span>
                <strong>
                  {tab === "Active"
                    ? "You’re all caught up"
                    : "No recently resolved alerts"}
                </strong>
                <span className="text-muted text-body">
                  {tab === "Active"
                    ? "No bills or staff salaries are due."
                    : "Paid alerts stay here through the following month."}
                </span>
              </div>
            ) : (
              Array.from(groupByPeriod(visible), ([month, items]) => (
                <div className="content-arrival" key={month}>
                  <h3 className="m-0 bg-canvas text-muted text-[13px] font-medium px-5 sm:px-6 py-3">
                    {monthLabel(month)}
                  </h3>
                  <div className="divide-y divide-line mx-5 sm:mx-6">
                    {items.map((a) =>
                      a.kind === "bill" ? (
                        <button
                          key={key(a)}
                          disabled={busy}
                          className="grid gap-1 text-left py-4 w-full"
                          onClick={() => {
                            close();
                            onBill(a);
                          }}
                        >
                          <strong>
                            {a.name} ·{" "}
                            {a.amount ? money(a.amount) : "Amount pending"}
                          </strong>
                          <span className="text-muted text-body">
                            {a.resolved
                              ? "Due " + displayDate(a.due)
                              : dueLabel(a.due)}
                          </span>
                          <span className="text-brand text-body">
                            {a.resolved
                              ? "View payment"
                              : a.amount
                                ? "Mark as paid"
                                : "Enter bill"}{" "}
                            →
                          </span>
                        </button>
                      ) : (
                        <SalaryRow
                          key={key(a)}
                          alert={a}
                          preparing={preparing === key(a)}
                          busy={busy}
                          onPay={() => void prepare(a)}
                        />
                      ),
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}

function groupByPeriod(alerts: Alert[]) {
  const groups = new Map<string, Alert[]>();
  for (const alert of alerts) {
    const group = groups.get(alert.period) ?? [];
    group.push(alert);
    groups.set(alert.period, group);
  }
  return groups;
}

function SalaryRow({
  alert: a,
  preparing,
  busy,
  onPay,
}: {
  alert: SalaryAlert;
  preparing: boolean;
  busy: boolean;
  onPay: () => void;
}) {
  return (
    <article className="py-5">
      <div className="flex gap-3 items-start">
        <span className="hidden min-[370px]:flex">
          <Avatar name={a.name} />
        </span>
        <div className="flex-1 min-w-0 wrap-anywhere">
          <strong className="block text-[15px] leading-5 font-semibold">
            {a.name}
          </strong>
          <div className="mt-1 text-muted text-[13px]">
            {a.roles.join(" · ")}
          </div>
        </div>
        <div className="text-right">
          <strong className="block text-base font-semibold leading-5 tabular-nums">
            {money(a.resolved ? a.paid : a.pending)}
          </strong>
          <div className="mt-1 text-muted text-[13px]">
            {a.resolved ? "Paid in full" : "Remaining"}
          </div>
        </div>
      </div>
      {!a.resolved && a.paid > 0 && (
        <div className="mt-3">
          <div className="h-1.5 bg-brand-soft rounded-full">
            <div
              className="h-full bg-brand rounded-full"
              style={{
                width: (100 * a.paid) / (a.paid + a.pending) + "%",
              }}
            />
          </div>
          <div className="mt-1.5 text-muted text-caption">
            {money(a.paid)} of {money(a.paid + a.pending)} paid
          </div>
        </div>
      )}
      {!a.resolved && (
        <div className="flex flex-wrap items-center justify-between gap-2 mt-4">
          <div
            className={`flex gap-1.5 items-center text-caption font-medium ${a.daysLate ? "text-red-700" : "text-amber-800"}`}
          >
            <Clock3
              className={a.daysLate ? "self-start mt-0.5" : ""}
              size={14}
            />
            {a.daysLate ? (
              <span>
                {a.daysLate} day{a.daysLate === 1 ? "" : "s"} overdue
                <span className="block text-muted font-normal mt-0.5">
                  Due{" "}
                  {new Date(a.due).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    timeZone: "UTC",
                  })}
                </span>
              </span>
            ) : (
              "Due today"
            )}
          </div>
          <button
            disabled={busy}
            aria-busy={preparing}
            onClick={onPay}
            aria-description={a.name + " · " + monthLabel(a.period)}
            className="relative inline-flex items-center gap-1.5 text-[13px] bg-brand-soft text-brand rounded-xl px-2.5 min-h-10 hover:bg-brand hover:text-white"
          >
            <span
              className={`inline-flex items-center gap-1.5 ${preparing ? "invisible" : ""}`}
            >
              Record payment{" "}
              <ArrowRight className="max-[340px]:hidden" size={15} />
            </span>
            {preparing && (
              <span
                role="status"
                className="absolute inset-0 flex items-center justify-center gap-1.5"
              >
                <Spinner />
                Opening…
              </span>
            )}
          </button>
        </div>
      )}
    </article>
  );
}
