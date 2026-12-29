import { useEffect, useState } from "react";
import { Bell, CheckCircle2, X } from "lucide-react";
import type { Nest, View } from "../contracts/nest.ts";
import type { Staff, SalaryAlert } from "../contracts/staff.ts";
import { statement } from "../domain/staff.ts";
import { api } from "./api.ts";
import { Sheet } from "./merchants.tsx";
import { PaymentForm } from "./staff-forms.tsx";
import { money } from "./money.ts";
import { Button, Row, Segments } from "./ui.tsx";

const key = (a: SalaryAlert) => a.staff + a.period;
const monthLabel = (m: string) =>
  new Date(m).toLocaleString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

export function Alerts({
  nest,
  refresh,
  disabled,
}: {
  nest: Nest;
  refresh: () => Promise<void>;
  disabled: boolean;
}) {
  const stay = nest.id;
  const [open, show] = useState(false),
    [tab, select] = useState<"Active" | "Resolved">("Active");
  const [rows, set] = useState<SalaryAlert[] | null>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const [payment, pay] = useState<{
    person: Staff;
    month: string;
    ledger: View;
  }>();
  const [notice, notify] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let seq = 0;
    let active: Set<string> | undefined;
    const load = async () => {
      const request = ++seq;
      try {
        const list = await api({ action: "listAlerts", stay });
        if (request !== seq) return;
        const done = list.find((a) => a.resolved && active?.has(key(a)));
        if (done)
          notify(
            done.name +
              " · " +
              monthLabel(done.period) +
              " salary paid in full",
          );
        active = new Set(list.filter((a) => !a.resolved).map(key));
        set(list);
      } catch {
        if (request === seq) set(null);
      }
    };
    const change = () => void load();
    const poll = () => {
      if (!document.hidden) change();
    };
    change();
    window.addEventListener("focus", change);
    window.addEventListener("nest-alerts-changed", change);
    const timer = setInterval(poll, 60000);
    return () => {
      seq++;
      clearInterval(timer);
      window.removeEventListener("focus", change);
      window.removeEventListener("nest-alerts-changed", change);
    };
  }, [stay, attempt]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => notify(""), 3500);
    return () => clearTimeout(t);
  }, [notice]);
  const count = rows?.filter((a) => !a.resolved).length ?? 0;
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
  async function prepare(a: SalaryAlert) {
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
        className="relative grid place-items-center size-9 shrink-0 rounded-full hover:bg-brand-soft text-brand"
        onClick={() => {
          select("Active");
          show(true);
          retry((n) => n + 1);
        }}
      >
        <Bell size={20} />
        {count > 0 && (
          <span className="absolute -top-1 -right-1 rounded-full text-white bg-brand text-[11px] leading-4 min-w-4 px-1">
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
          <Row>
            <h2>{payment ? "Record payment" : "Alerts"}</h2>
            <button
              aria-label="Close"
              onClick={close}
              disabled={busy}
              className="p-2"
            >
              <X size={19} />
            </button>
          </Row>
          {error && <p role="alert">{error}</p>}
          {payment ? (
            <fieldset disabled={busy} className="min-w-0 m-0 p-0 border-0">
              <p className="text-muted mb-4">
                {payment.person.profile.name} · {monthLabel(payment.month)}
              </p>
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
            </fieldset>
          ) : (
            <div className="grid gap-4 mt-4">
              <Segments
                label="Alert status"
                full
                options={["Active", "Resolved"] as const}
                value={tab}
                onChange={select}
                disabled={busy}
              />
              {rows === undefined ? (
                <p role="status">Loading alerts…</p>
              ) : !visible ? (
                <button onClick={() => retry((n) => n + 1)}>
                  Unable to load alerts. Retry
                </button>
              ) : !visible.length ? (
                <div className="text-center py-10 text-muted">
                  <CheckCircle2 size={32} className="mx-auto mb-3 text-brand" />
                  {tab === "Active"
                    ? "You’re all caught up"
                    : "No recently resolved alerts"}
                </div>
              ) : (
                visible.map((a) => (
                  <article
                    key={key(a)}
                    className="grid gap-3 border border-line rounded-2xl p-4"
                  >
                    <Row>
                      <strong className="wrap-anywhere">{a.name}</strong>
                      <span
                        className={`shrink-0 text-caption rounded-full px-2 py-1 ${a.resolved ? "bg-emerald-50 text-emerald-800" : a.daysLate ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-800"}`}
                      >
                        {a.resolved
                          ? "Paid"
                          : a.daysLate
                            ? `${a.daysLate} day${a.daysLate === 1 ? "" : "s"} overdue`
                            : "Due today"}
                      </span>
                    </Row>
                    <div className="text-muted text-body wrap-anywhere">
                      {a.roles.join(" · ")}
                      <br />
                      {monthLabel(a.period)} salary
                    </div>
                    <div>
                      <strong className="text-xl tabular-nums">
                        {money(a.resolved ? a.paid : a.pending)}
                      </strong>{" "}
                      {a.resolved ? "paid" : "remaining"}
                      {!a.resolved && a.paid > 0 && (
                        <div className="text-muted text-caption">
                          {money(a.paid)} already paid
                        </div>
                      )}
                    </div>
                    {!a.resolved && (
                      <Button disabled={busy} onClick={() => void prepare(a)}>
                        Record payment
                      </Button>
                    )}
                  </article>
                ))
              )}
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}
