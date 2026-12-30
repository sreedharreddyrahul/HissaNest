import { useContext } from "react";
import { PageActivity } from "./loading.tsx";
import { Card, Row, Button } from "./ui.tsx";
import { displayDate } from "../shared/dates.ts";
import { useState } from "react";
import {
  House,
  Plane,
  CircleHelp,
  CalendarRange,
  Undo2,
  Check,
  ChevronRight,
} from "lucide-react";
import { indiaToday } from "../domain/ledger.ts";

const options = [
  { code: "H", label: "In Nest", Icon: House },
  { code: "A", label: "Away", Icon: Plane },
  { code: "?", label: "Unknown", Icon: CircleHelp },
] as const;
type Mark = (typeof options)[number]["code"];
type Props = {
  month: string;
  days: string;
  original: string;
  pending: boolean;
  locked: boolean;
  change: (days: string) => void;
  save: () => void;
};

export function AvailabilityCalendar({
  month,
  days,
  original,
  pending,
  locked,
  change,
  save,
}: Props) {
  const saving = useContext(PageActivity) === "availability";
  const [mark, setMark] = useState<Mark>("H");
  const [range, setRange] = useState(false);
  const [start, setStart] = useState<number>();
  const [history, setHistory] = useState<string[]>([]);
  const first = new Date(month + "-01T00:00Z");
  const offset = (first.getUTCDay() + 6) % 7;
  const label = first.toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const dateFor = (i: number) => month + "-" + String(i + 1).padStart(2, "0");
  const today = indiaToday();
  const total = days.replaceAll("-", "").length;
  const remaining = days.split("?").length - 1;
  const changed = [...days].filter((day, i) => day !== original[i]).length;
  const editable = total > 0 && !locked;
  const current = options.find((option) => option.code === mark)!;
  function update(next: string) {
    setStart(undefined);
    setRange(false);
    if (next === days) return;
    setHistory([...history, days]);
    change(next);
  }
  function select(i: number) {
    if (range && start === undefined) {
      setStart(i);
      return;
    }
    const from = Math.min(start ?? i, i),
      to = Math.max(start ?? i, i);
    update(
      days.slice(0, from) +
        days.slice(from, to + 1).replace(/[^-]/g, mark) +
        days.slice(to + 1),
    );
  }
  function fill(code: Mark, unknownOnly = false) {
    update(days.replace(unknownOnly ? /\?/g : /[^-]/g, code));
    setMark(code === "H" ? "A" : "H");
  }
  return (
    <Card id="availability" aria-label="My availability">
      <div className="date-editor min-w-0">
        <div className="date-toolbar flex items-center flex-wrap justify-between">
          <h2>My dates</h2>
          {editable && (
            <button
              className="range-toggle"
              disabled={pending}
              aria-pressed={range}
              onClick={() => {
                setRange(!range);
                setStart(undefined);
              }}
            >
              <CalendarRange size={16} />
              {range ? "Cancel range" : "Select range"}
            </button>
          )}
        </div>
        <div
          className="date-palette flex items-center"
          role="group"
          aria-label="Day status"
        >
          {options.map(({ code, label, Icon }) => (
            <button
              key={code}
              className={code === "?" ? "U" : code}
              disabled={pending || !editable}
              aria-pressed={editable && mark === code}
              onClick={() => setMark(code)}
            >
              <Icon size={17} />
              {label}
              <b>{days.split(code).length - 1}</b>
            </button>
          ))}
        </div>
        <p aria-live="polite" className="text-[13px]">
          {!total
            ? "You weren’t a resident this month."
            : locked
              ? "This month is finalized."
              : range
                ? start === undefined
                  ? "Choose the first date to mark " + current.label + "."
                  : "Starting " +
                    displayDate(dateFor(start)) +
                    ". Choose the last date to mark " +
                    current.label +
                    "."
                : "Tap a date to mark it " + current.label + "."}
        </p>
        <div
          className="date-grid grid grid-cols-7 tabular-nums text-center"
          role="group"
          aria-label={label}
        >
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
            <small key={day}>{day}</small>
          ))}
          {Array.from({ length: offset }, (_, i) => (
            <span key={"pad" + i} />
          ))}
          {[...days].map((code, i) => {
            const option = options.find((o) => o.code === code);
            const isToday = dateFor(i) === today;
            return (
              <button
                key={i}
                disabled={pending || !editable || !option}
                className={code === "?" ? "U" : code}
                data-start={start === i || undefined}
                aria-current={isToday ? "date" : undefined}
                aria-label={`${displayDate(dateFor(i))}, ${option?.label ?? "outside your Nest"}${start === i ? ", range start" : ""}`}
                onClick={() => select(i)}
              >
                {i + 1}
                {option && code !== "?" && (
                  <option.Icon size={13} aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className="date-summary min-w-0 bg-canvas">
        <div className="date-progress tabular-nums">
          <Row>
            <h3>Days marked</h3>
            <b>
              {total - remaining} / {total}
            </b>
          </Row>
          <progress
            value={total - remaining}
            max={total || 1}
            aria-label="Days marked"
          />
          <small>
            {!total
              ? "Outside your Nest"
              : remaining
                ? `${remaining} ${remaining === 1 ? "day" : "days"} still unknown`
                : "All days marked"}
          </small>
        </div>
        {editable && (
          <div className="date-shortcuts">
            <h3>Quick actions</h3>
            {remaining > 0 && remaining < total && (
              <button
                className="fill-unknown"
                disabled={pending}
                onClick={() => fill("H", true)}
              >
                <House size={16} />
                Mark unknown days as In Nest
                <ChevronRight size={15} />
              </button>
            )}
            <button
              disabled={pending || days.replace(/[^-]/g, "H") === days}
              onClick={() => fill("H")}
            >
              <House size={16} />
              In Nest all month
              <ChevronRight size={15} />
            </button>
            <button
              disabled={pending || days.replace(/[^-]/g, "A") === days}
              onClick={() => fill("A")}
            >
              <Plane size={16} />
              Away all month
              <ChevronRight size={15} />
            </button>
            <button
              disabled={pending || remaining === total}
              onClick={() => fill("?")}
            >
              <CircleHelp size={16} />
              Clear dates
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
      {editable && (
        <div
          className="date-footer flex items-center max-[601px]:grid"
          data-dirty={changed > 0}
        >
          <span aria-live="polite">
            {changed
              ? `${changed} unsaved ${changed === 1 ? "change" : "changes"}`
              : "No unsaved changes"}
          </span>
          <button
            className="date-undo"
            disabled={pending || !history.length}
            onClick={() => {
              setStart(undefined);
              setRange(false);
              change(history[history.length - 1]);
              setHistory(history.slice(0, -1));
            }}
          >
            <Undo2 size={16} />
            Undo
          </button>
          <Button
            disabled={!changed || pending || start !== undefined}
            loading={saving && "Saving…"}
            onClick={save}
          >
            <Check size={17} />
            Save availability
          </Button>
        </div>
      )}
    </Card>
  );
}
