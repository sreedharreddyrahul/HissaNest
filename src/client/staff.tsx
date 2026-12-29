import { useState, useEffect } from "react";
import {
  BriefcaseBusiness,
  Phone,
  Plus,
  Search,
  CalendarDays,
  Pencil,
  Wallet,
  UserRoundMinus,
  History,
  ArrowRight,
  X,
} from "lucide-react";
import { api } from "./api.ts";
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  Row,
  Segments,
  Select,
} from "./ui.tsx";
import { Sheet } from "./merchants.tsx";
import { RowActions } from "./row-actions.tsx";
import { money } from "./money.ts";
import { displayDate } from "../shared/dates.ts";
import type { Nest, Result, View } from "../contracts/nest.ts";
import { statement, marks } from "../domain/staff.ts";
import { type Staff, type StaffRequest } from "../contracts/staff.ts";
import { indiaToday, lastDay } from "../domain/ledger.ts";
import { StaffForm, PaymentForm, SalaryForm, week } from "./staff-forms.tsx";

export function StaffReminder({
  stay,
  month,
  open,
}: {
  stay: string;
  month: string;
  open: () => void;
}) {
  const [due, set] = useState<Result<"staffDue">>();
  useEffect(() => {
    let live = true;
    api({ action: "staffDue", stay, month })
      .then((x) => {
        if (live) set(x);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [stay, month]);
  if (!due?.count) return null;
  return (
    <button
      onClick={open}
      className="flex w-full justify-between rounded-xl bg-brand-soft text-brand p-4 my-4 text-body"
    >
      <Wallet size={18} />
      Staff salary due · {money(due.pending)}
      <ArrowRight size={17} />
    </button>
  );
}

const labels = {
  add: "Add staff",
  edit: "Edit profile",
  salary: "Revise salary",
  archive: "Mark inactive",
  pay: "Record payment",
  details: "Staff details",
  history: "Payment history",
  attendance: "Attendance",
};
type Mode = keyof typeof labels;
const filters = ["All", "Active", "Inactive"] as const;
type Props = {
  nest: Nest;
  month: string;
  ledger: View;
  refresh: () => Promise<void>;
};
export function StaffPage({ nest, month, ledger, refresh }: Props) {
  const [rows, set] = useState<Staff[]>(),
    [query, search] = useState(""),
    [filter, choose] = useState<(typeof filters)[number]>("All");
  const [modal, open] = useState<{ mode: Mode; id?: string }>(),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [attempt, reload] = useState(0),
    [failure, fail] = useState(false);
  const stay = nest.id;
  useEffect(() => {
    let live = true;
    fail(false);
    api({ action: "staffList", stay, month })
      .then((x) => {
        if (live) set(x);
      })
      .catch(() => {
        if (live) {
          fail(true);
          set(undefined);
        }
      });
    return () => {
      live = false;
    };
  }, [stay, month, attempt]);
  function show(mode: Mode, id?: string) {
    warn("");
    open({ mode, id });
  }
  async function submit(b: StaffRequest) {
    if (busy) return;
    wait(true);
    warn("");
    try {
      await api(b);
      if (b.action !== "staffMark") open(undefined);
      if (b.action === "staffAdd") {
        choose("All");
        search("");
      }
      reload((n) => n + 1);
      if (b.action === "staffPay") await refresh();
    } catch (e) {
      warn(e instanceof Error ? e.message : "Unable to save. Please retry.");
    } finally {
      wait(false);
    }
  }
  if (failure)
    return (
      <Card>
        <p>Couldn’t load Nest Staff. Check your access.</p>
        <Button variant="link" onClick={() => reload((x) => x + 1)}>
          Retry
        </Button>
      </Card>
    );
  if (!rows) return <Card>Loading staff…</Card>;
  const today = indiaToday();
  const data = rows.map((person) => ({
    person,
    ...statement(person, month, today),
    active: !person.end,
  }));
  const visible = data.filter(
    ({ person: p, active }) =>
      (filter === "All" || active === (filter === "Active")) &&
      [p.profile.name, ...p.profile.roles]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const totals = data.reduce(
    (sum, r) => [sum[0] + r.salary, sum[1] + r.paid, sum[2] + r.pending],
    [0, 0, 0],
  );
  const selected = rows.find((r) => r.id === modal?.id);
  const name = selected?.profile.name;
  return (
    <div className="@container grid gap-5">
      <div className="grid gap-3 grid-cols-1 @[530px]:grid-cols-3 @max-[530px]:bg-surface @max-[530px]:rounded-card @max-[530px]:border @max-[530px]:border-solid @max-[530px]:border-line @max-[530px]:p-4">
        {["Monthly salary", "Paid", "Pending"].map((label, i) => (
          <Card
            key={label}
            className="flex items-center justify-between @[530px]:items-start @[530px]:flex-col gap-2 @max-[530px]:p-0! @max-[530px]:shadow-none @max-[530px]:border-0"
          >
            <span className="text-muted text-body">{label}</span>
            <strong
              className={
                "tabular-nums text-xl wrap-anywhere " +
                ["text-ink", "text-positive", "text-brand"][i]
              }
            >
              {money(totals[i])}
            </strong>
          </Card>
        ))}
      </div>
      <div className="flex flex-wrap gap-3 items-center">
        <Segments
          label="Staff status"
          options={filters}
          value={filter}
          onChange={choose}
        />
        <label className="relative flex-1 min-w-36">
          <Search
            size={16}
            className="absolute top-1/2 left-3 -translate-y-1/2 pointer-events-none text-muted"
          />
          <input
            className="pl-9 text-body h-11"
            type="search"
            aria-label="Search staff"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="Search staff"
          />
        </label>
        {nest.isAdmin && (
          <Button className="w-auto mt-0 py-3" onClick={() => show("add")}>
            <Plus size={17} />
            Add staff
          </Button>
        )}
      </div>
      {!visible.length ? (
        <Card>
          <EmptyState>
            <BriefcaseBusiness size={34} className="text-brand mb-3" />
            <h2>{rows.length ? "No matching staff" : "No staff added yet"}</h2>
            <p>
              {rows.length
                ? "Try another name or filter."
                : nest.isAdmin
                  ? "Add one profile for each person, even if they do several jobs."
                  : "Your Nest admin can add staff here."}
            </p>
          </EmptyState>
        </Card>
      ) : (
        <div className="grid grid-cols-1 @[780px]:grid-cols-2 gap-4">
          {visible.map(
            ({
              person: p,
              deadline,
              salary,
              paid,
              pending,
              status,
              employed,
              active,
            }) => {
              const f = p.profile,
                act = (mode: Mode) => show(mode, p.id);
              return (
                <Card key={p.id} className="grid gap-5 content-start">
                  <div className="flex items-center gap-3">
                    <Avatar
                      name={f.name}
                      src={
                        p.photo
                          ? "data:image/webp;base64," + p.photo
                          : undefined
                      }
                    />
                    <div className="grow min-w-0">
                      <h2 className="wrap-anywhere">{f.name}</h2>
                      <div className="flex gap-1 flex-wrap mt-1.5">
                        {[...f.roles, ...(active ? [] : ["Inactive"])].map(
                          (r) => (
                            <span
                              key={r}
                              className="rounded-lg text-caption px-2 py-1 bg-brand-soft text-brand wrap-anywhere"
                            >
                              {r}
                            </span>
                          ),
                        )}
                      </div>
                    </div>
                    {f.phone && (
                      <a
                        className="text-brand p-2"
                        href={"tel:" + f.phone}
                        aria-label={"Call " + f.name}
                      >
                        <Phone size={18} />
                      </a>
                    )}
                    <RowActions label={f.name} busy={busy}>
                      {nest.isAdmin && active && (
                        <>
                          <button onClick={() => act("edit")}>
                            <Pencil size={16} />
                            Edit profile
                          </button>
                          <button onClick={() => act("salary")}>
                            <Wallet size={16} />
                            Revise salary
                          </button>
                        </>
                      )}
                      <button onClick={() => act("history")}>
                        <History size={16} />
                        Payment history
                      </button>
                      {nest.isAdmin && active && p.start <= today && (
                        <button
                          className="destructive"
                          onClick={() => act("archive")}
                        >
                          <UserRoundMinus size={16} />
                          Mark inactive
                        </button>
                      )}
                    </RowActions>
                  </div>
                  {employed ? (
                    <>
                      <div className="flex flex-wrap gap-3 justify-between text-body tabular-nums">
                        <div>
                          <small>Monthly salary</small>
                          <strong>{money(salary)}</strong>
                        </div>
                        <div>
                          <small>Due date</small>
                          {displayDate(deadline)}
                        </div>
                        <div>
                          <small>Status</small>
                          <span
                            className={
                              status === "Paid"
                                ? "text-positive"
                                : status === "Overdue"
                                  ? "text-negative"
                                  : status === "Upcoming"
                                    ? "text-muted"
                                    : "text-amber-700"
                            }
                          >
                            {status}
                          </span>
                        </div>
                      </div>
                      {paid > 0 && pending > 0 && (
                        <small>
                          {money(paid)} paid · {money(pending)} remaining
                        </small>
                      )}
                      {f.days.length > 0 && (
                        <div className="grid grid-cols-7 gap-1">
                          {week.map((d, i) => (
                            <span
                              key={d}
                              className={
                                "text-center rounded-lg py-2 text-caption " +
                                (f.days.includes(i)
                                  ? "bg-brand-soft text-brand"
                                  : "bg-canvas text-muted")
                              }
                            >
                              {d}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <small>
                      {month < p.start
                        ? "Starts " + displayDate(p.start)
                        : "Ended " + displayDate(p.end!)}
                    </small>
                  )}
                  <div className="flex flex-wrap items-center gap-3 pt-3 border-0 border-t border-solid border-line">
                    <Button variant="link" onClick={() => act("details")}>
                      View details
                    </Button>
                    {employed && (
                      <Button variant="link" onClick={() => act("attendance")}>
                        <CalendarDays size={15} />
                        Attendance
                      </Button>
                    )}
                    {pending > 0 && month <= today && p.start <= today ? (
                      <Button
                        className="mt-0 ml-auto py-2.5 w-auto text-body"
                        onClick={() => act("pay")}
                      >
                        Record payment
                      </Button>
                    ) : (
                      <Button
                        className="ml-auto"
                        variant="link"
                        onClick={() => act("history")}
                      >
                        Payment history
                      </Button>
                    )}
                  </div>
                </Card>
              );
            },
          )}
        </div>
      )}
      {modal && (
        <Sheet
          busy={busy}
          label={labels[modal.mode]}
          close={() => open(undefined)}
        >
          <Row>
            <h2>{labels[modal.mode]}</h2>
            <button
              disabled={busy}
              aria-label="Close"
              onClick={() => open(undefined)}
            >
              <X size={19} />
            </button>
          </Row>
          {name && (
            <p className="text-muted wrap-anywhere">
              {name} · {month.slice(0, 7)}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <fieldset className="border-0 p-0 m-0 min-w-0" disabled={busy}>
            {(modal.mode === "add" || modal.mode === "edit") && (
              <StaffForm stay={stay} person={selected} submit={submit} />
            )}
            {selected && (
              <>
                {modal.mode === "pay" && (
                  <PaymentForm
                    linked={() => {
                      open(undefined);
                      reload((n) => n + 1);
                      void refresh();
                    }}
                    person={selected}
                    nest={nest}
                    month={month}
                    ledger={ledger}
                    submit={submit}
                  />
                )}
                {(modal.mode === "salary" || modal.mode === "archive") && (
                  <SalaryForm
                    person={selected}
                    stay={stay}
                    archive={modal.mode === "archive"}
                    submit={submit}
                  />
                )}
                {modal.mode === "attendance" && (
                  <Attendance
                    person={selected}
                    stay={stay}
                    month={month}
                    submit={submit}
                  />
                )}
                {modal.mode === "details" && <Details person={selected} />}
                {modal.mode === "history" && <HistoryList person={selected} />}
              </>
            )}
          </fieldset>
        </Sheet>
      )}
    </div>
  );
}
function Details({ person: p }: { person: Staff }) {
  const f = p.profile;
  return (
    <div className="grid gap-3 text-body wrap-anywhere">
      {f.phone && (
        <a className="text-brand" href={"tel:" + f.phone}>
          {f.phone}
        </a>
      )}
      <span>{f.roles.join(" · ")}</span>
      <span>
        Started {displayDate(p.start)}{" "}
        {p.end && " · Ended " + displayDate(p.end)}
      </span>
      <span>
        {f.days.map((i) => week[i]).join(", ")} {f.hours}
      </span>
      <span>
        Due day {f.due} · {f.method}
      </span>
      {f.notes && (
        <p className="rounded-xl p-3 bg-canvas whitespace-pre-wrap">
          {f.notes}
        </p>
      )}
      <h3>Salary history</h3>
      {p.salaries.map((s) => (
        <Row key={s.month + String(s.adjustment)}>
          <span>
            {s.adjustment ? "Only in " : "From "}
            {s.month.slice(0, 7)}
          </span>
          <b>{money(s.amount)}</b>
        </Row>
      ))}
    </div>
  );
}
function HistoryList({ person }: { person: Staff }) {
  return (
    <div className="grid gap-3">
      {!person.payments.length && <p>No payments recorded yet.</p>}
      {person.payments.map((p) => (
        <div key={p.expense} className="bg-canvas p-3 rounded-xl text-body">
          <Row>
            <b>{p.period.slice(0, 7)} salary</b>
            <b>{money(p.amount)}</b>
          </Row>
          <small>
            Paid by {p.payer} · {displayDate(p.date)} · {p.method}
          </small>
        </div>
      ))}
    </div>
  );
}
type FormProps = {
  person: Staff;
  stay: string;
  month: string;
  submit: (b: StaffRequest) => Promise<void>;
};
function Attendance({ person: p, stay, month, submit }: FormProps) {
  const today = indiaToday();
  const days = Array.from(
    { length: Number(lastDay(month).slice(-2)) },
    (_, i) => month.slice(0, 8) + String(i + 1).padStart(2, "0"),
  );
  const [day, select] = useState("");
  const possible = (d: string) => d >= p.start && (!p.end || d <= p.end);
  function status(d: string) {
    return (
      p.attendance[d] ??
      (p.profile.days.length &&
      !p.profile.days.includes((new Date(d).getUTCDay() + 6) % 7)
        ? "Weekly off"
        : undefined)
    );
  }
  const colors = {
    Present: "bg-emerald-100 text-emerald-800",
    Leave: "bg-amber-100 text-amber-800",
    Absent: "bg-red-100 text-red-800",
    "Weekly off": "bg-slate-100 text-slate-600",
  };
  return (
    <div className="grid gap-4 text-body">
      <div className="grid grid-cols-7 gap-1 text-center">
        {week.map((d) => (
          <small key={d}>{d}</small>
        ))}
        {days.map((d) => {
          const mark = status(d);
          return (
            <button
              key={d}
              disabled={!possible(d) || d > today}
              style={
                d === month
                  ? { gridColumnStart: ((new Date(d).getUTCDay() + 6) % 7) + 1 }
                  : undefined
              }
              aria-label={d + " " + (mark ?? "Unmarked")}
              aria-pressed={day === d}
              onClick={() => select(d)}
              className={
                "rounded-lg h-10 aria-pressed:ring-2 ring-brand disabled:opacity-40 " +
                (mark && possible(d) ? colors[mark] : "bg-canvas")
              }
            >
              {Number(d.slice(-2))}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-2">
        {marks.map((m) => (
          <span key={m} className={"text-caption p-2 rounded-lg " + colors[m]}>
            {m} ·{" "}
            {
              days.filter((d) => possible(d) && d <= today && status(d) === m)
                .length
            }
          </span>
        ))}
      </div>
      {day ? (
        <label>
          {displayDate(day)}
          <Select
            aria-label="Attendance status"
            value={p.attendance[day] ?? ""}
            onChange={(e) =>
              submit({
                action: "staffMark",
                stay,
                staff: p.id,
                date: day,
                status: (e.target.value as (typeof marks)[number]) || null,
              })
            }
          >
            <option value="">Use schedule</option>
            {marks.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </Select>
        </label>
      ) : (
        <span>Choose a day to mark attendance.</span>
      )}
      <small>Attendance never changes salary.</small>
    </div>
  );
}
