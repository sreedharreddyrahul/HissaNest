import { Spinner } from "./loading.tsx";
import { useRef, useState } from "react";
import { Check, Sun, X, Coffee, RotateCcw, Undo2 } from "lucide-react";
import type { Staff } from "../contracts/staff.ts";
import { marks } from "../domain/staff.ts";
import { indiaToday, lastDay } from "../domain/ledger.ts";
import { api } from "./api.ts";
import { Sheet } from "./merchants.tsx";
import { Avatar, Row } from "./ui.tsx";
import { week } from "./staff-forms.tsx";

type Mark = (typeof marks)[number];
type Change = { date: string; status: Mark | null };
const palette = {
  Present: { color: "H", Icon: Check },
  Leave: { color: "A", Icon: Sun },
  Absent: { color: "bg-red-100 text-red-800", Icon: X },
  "Weekly off": { color: "bg-slate-200 text-slate-700", Icon: Coffee },
};
const weekday = (date: string) => (new Date(date).getUTCDay() + 6) % 7;
const shortDate = (date: string) =>
  new Date(date).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

export function StaffAttendance({
  person,
  stay,
  month,
  close,
  onSaved,
}: {
  person: Staff;
  stay: string;
  month: string;
  close: () => void;
  onSaved: (attendance: Staff["attendance"]) => void;
}) {
  const [mark, choose] = useState<Mark | null>("Present");
  const [previous, remember] = useState<Change>();
  const queue = useRef<Change[]>([]);
  const [pending, setPending] = useState<Change[]>([]);
  const saving = pending[0];
  const [error, warn] = useState("");
  const [notice, announce] = useState("");
  const today = indiaToday();
  const label = new Date(month).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const { attendance, profile } = person;
  function scheduled(date: string) {
    return profile.days.length && !profile.days.includes(weekday(date))
      ? "Weekly off"
      : undefined;
  }
  const visible = { ...attendance };
  for (const { date, status } of pending) {
    if (status) visible[date] = status;
    else delete visible[date];
  }
  const days = Array.from(
    { length: Number(lastDay(month).slice(-2)) },
    (_, i) => {
      const date = month.slice(0, 8) + String(i + 1).padStart(2, "0");
      const employed =
        date >= person.start && (!person.end || date <= person.end);
      const enabled = employed && date <= today;
      const status = visible[date] ?? scheduled(date);
      return { date, enabled, employed, status };
    },
  );
  const available = days.filter((d) => d.enabled);
  const unmarked = available.filter((d) => !d.status).length;
  async function apply(change: Change, undo = false) {
    if ((visible[change.date] ?? null) === change.status) {
      announce(
        shortDate(change.date) +
          (change.status
            ? " is already marked " + change.status
            : " already follows the schedule"),
      );
      return;
    }
    // Keep rapid taps in order, including corrections to the same day.
    const jobs = queue.current;
    jobs.push(change);
    setPending([...jobs]);
    if (jobs.length > 1) return;
    warn("");
    announce("");
    let current = attendance;
    while (jobs.length) {
      const { date, status } = jobs[0];
      const before = current[date] ?? null;
      try {
        await api({
          action: "staffMark",
          stay,
          date,
          status,
          staff: person.id,
        });
      } catch {
        const affected = [...new Set(jobs.map((job) => shortDate(job.date)))];
        warn(
          "Couldn’t confirm attendance for " +
            affected.join(", ") +
            ". Check these dates and try again.",
        );
        jobs.length = 0;
        setPending([]);
        return;
      }
      current = { ...current };
      if (status) current[date] = status;
      else delete current[date];
      onSaved(current);
      remember(undo ? undefined : { date, status: before });
      announce(
        (undo ? "Undone" : "Saved") +
          " · " +
          shortDate(date) +
          " · " +
          (status ?? scheduled(date) ?? "Unmarked"),
      );
      undo = false;
      jobs.shift();
      setPending([...jobs]);
    }
  }
  return (
    <Sheet label="Attendance" busy={!!saving} close={close}>
      <Row>
        <div className="flex items-center min-w-0 gap-3">
          <Avatar
            name={profile.name}
            src={
              person.photo
                ? "data:image/webp;base64," + person.photo
                : undefined
            }
          />
          <div className="min-w-0">
            <h2>Attendance</h2>
            <small className="wrap-anywhere mt-1">
              {profile.name} · {label}
            </small>
          </div>
        </div>
        <button
          type="button"
          className="size-10 shrink-0 rounded-full hover:bg-brand-soft text-muted"
          aria-label="Close attendance"
          disabled={!!saving}
          onClick={close}
        >
          <X size={19} />
        </button>
      </Row>
      <div
        className="grid grid-cols-2 gap-2.5 my-4"
        role="group"
        aria-label="Day status"
      >
        {marks.map((m) => {
          const { Icon, color } = palette[m];
          return (
            <button
              key={m}
              type="button"
              className={
                color +
                " flex items-center justify-start gap-2 px-3 min-h-11 rounded-control text-[13px] hover:text-ink aria-pressed:outline-brand"
              }
              aria-label={m}
              aria-pressed={mark === m}
              onClick={() => {
                choose(m);
                announce("");
              }}
            >
              <Icon size={16} aria-hidden />
              {m}
              <b className="ml-auto tabular-nums">
                {available.filter((d) => d.status === m).length}
              </b>
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2 text-caption">
        <span className="text-muted">
          {available.length ? unmarked + " unmarked" : "No editable dates"}
        </span>
        <button
          type="button"
          className="rounded-lg px-2 gap-1.5 text-brand min-h-9 aria-pressed:bg-brand-soft"
          aria-pressed={mark === null}
          onClick={() => {
            choose(null);
            announce("");
          }}
        >
          <RotateCcw size={14} />
          Use schedule
        </button>
      </div>
      <p className="my-2 text-[13px]" aria-live="polite">
        {!available.length
          ? "No dates in this month are available to mark."
          : mark
            ? "Tap a date to mark it " + mark + "."
            : "Tap a date to restore its scheduled status."}
      </p>
      <div
        className="grid grid-cols-7 gap-1.5 text-center tabular-nums"
        role="group"
        aria-label={label}
        aria-busy={!!saving}
      >
        {week.map((d) => (
          <small className="font-medium py-1" key={d}>
            {d}
          </small>
        ))}
        {days.map(({ date, status, employed, enabled }, index) => {
          const Icon = status ? palette[status].Icon : null;
          const description =
            shortDate(date) +
            ", " +
            (!employed
              ? "Outside employment"
              : !enabled
                ? "Future date"
                : (status ?? "Unmarked"));
          return (
            <button
              type="button"
              key={date}
              disabled={!enabled}
              data-saving={
                pending.some((item) => item.date === date) || undefined
              }
              title={description}
              aria-label={description}
              aria-current={date === today ? "date" : undefined}
              style={
                index === 0 ? { gridColumnStart: weekday(date) + 1 } : undefined
              }
              className={
                "h-11 data-saving:opacity-60 min-w-0 rounded-control gap-1 text-body font-medium max-[450px]:flex-col max-[450px]:gap-0 p-0 aria-[current=date]:ring-2 ring-inset ring-brand enabled:hover:bg-brand enabled:hover:text-surface " +
                (!employed
                  ? "line-through text-muted"
                  : !enabled
                    ? "bg-canvas text-muted"
                    : status
                      ? palette[status].color
                      : "U")
              }
              onClick={() => apply({ date, status: mark })}
            >
              {index + 1}
              {enabled && Icon && <Icon size={12} aria-hidden />}
            </button>
          );
        })}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="flex justify-between items-center gap-2 mt-4 pt-3 border-0 border-t border-solid border-line text-caption">
        <span
          className="text-muted inline-flex items-center gap-1"
          role="status"
        >
          {saving && <Spinner />}
          {saving
            ? "Saving " + shortDate(saving.date) + "…"
            : notice || "Changes save automatically."}
        </span>
        <button
          type="button"
          className="date-undo"
          disabled={!previous || !!saving}
          onClick={() => previous && apply(previous, true)}
        >
          <Undo2 size={15} />
          Undo
        </button>
      </div>
      <small>Attendance never changes salary.</small>
    </Sheet>
  );
}
