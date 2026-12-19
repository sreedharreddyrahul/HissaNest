import { useState, useId, useRef, useLayoutEffect } from "react";
import { CalendarDays } from "lucide-react";
import { displayDate, parseDate } from "../shared/dates.ts";

export function DateField({
  label,
  initial,
  min = "2000-01-01",
  max = "2099-12-31",
  onChange,
}: {
  label: string;
  initial: string;
  min?: string;
  max?: string;
  onChange?: (iso: string) => void;
}) {
  const [text, set] = useState(() => displayDate(initial));
  const [touched, touch] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const iso = parseDate(text);
  const error = !iso
    ? "Enter a valid date in DD/MM/YYYY format."
    : iso < min || iso > max
      ? "Choose a date from " +
        displayDate(min) +
        " to " +
        displayDate(max) +
        "."
      : "";
  useLayoutEffect(() => {
    input.current?.setCustomValidity(error);
  }, [error]);
  function update(value: string) {
    set(value);
    const parsed = parseDate(value);
    if (parsed && parsed >= min && parsed <= max) onChange?.(parsed);
  }
  return (
    <div className="date-field">
      <label htmlFor={id}>{label} (DD/MM/YYYY)</label>
      <div>
        <input
          ref={input}
          id={id}
          type="text"
          inputMode="numeric"
          placeholder="DD/MM/YYYY"
          value={text}
          autoComplete="off"
          required
          pattern="[0-9]{2}/[0-9]{2}/20[0-9]{2}"
          aria-invalid={touched && !!error}
          aria-describedby={id + "-error"}
          onChange={(e) => {
            const value = e.target.value;
            update(
              value
                .replace(/^(\d{2})(\d)/, "$1/$2")
                .replace(/^(\d{2}\/\d{2})(\d)/, "$1/$2"),
            );
          }}
          onBlur={() => touch(true)}
          onInvalid={() => touch(true)}
        />
        <input type="hidden" name="date" value={error ? "" : (iso ?? "")} />
        <span>
          <CalendarDays size={18} aria-hidden="true" />
          <input
            type="date"
            aria-label={"Choose " + label.toLowerCase() + " from calendar"}
            min={min}
            max={max}
            value={error ? "" : (iso ?? "")}
            onClick={(e) => {
              try {
                e.currentTarget.showPicker?.();
              } catch {
                /* Native control remains usable. */
              }
            }}
            onChange={(e) => {
              if (e.target.value) update(displayDate(e.target.value));
            }}
          />
        </span>
      </div>
      <small id={id + "-error"} aria-live="polite">
        {touched && error}
      </small>
    </div>
  );
}
