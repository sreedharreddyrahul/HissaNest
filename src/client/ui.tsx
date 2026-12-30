import { Spinner } from "./loading.tsx";
import { ChevronDown } from "lucide-react";
import { roleLabel } from "../domain/roles.ts";
import type { ComponentProps } from "react";

// Keep native element semantics, form submission, refs and ARIA attributes.
const buttons = {
  primary:
    "primary bg-brand text-surface hover:bg-brand-hover hover:text-surface shadow-sm",
  secondary:
    "secondary bg-surface text-ink hover:bg-brand-soft hover:text-brand-hover",
  link: "link text-brand hover:text-brand-hover hover:underline underline-offset-4",
  remove: "remove text-negative hover:text-red-800",
};

export function Button({
  variant = "primary",
  className = "",
  loading,
  children,
  ...props
}: ComponentProps<"button"> & {
  variant?: keyof typeof buttons;
  loading?: string | false;
}) {
  return (
    <button
      {...props}
      disabled={!!loading || props.disabled}
      aria-busy={loading ? true : props["aria-busy"]}
      aria-label={loading || props["aria-label"]}
      className={`${loading ? "relative" : ""} ${buttons[variant]} motion-safe:transition-colors disabled:pointer-events-none ${className}`}
    >
      {loading ? (
        <>
          <span
            className="invisible inline-flex items-center gap-[inherit]"
            aria-hidden="true"
          >
            {children}
          </span>
          <span
            role="status"
            className="absolute inset-0 flex items-center justify-center gap-1.5 px-1"
          >
            <Spinner />
            <span className="truncate">{loading}</span>
          </span>
        </>
      ) : (
        children
      )}
    </button>
  );
}

export function Card({ className = "", ...props }: ComponentProps<"section">) {
  return (
    <section
      {...props}
      className={`min-w-0 rounded-card border border-solid border-line bg-surface shadow-card ${className}`}
    />
  );
}

export function Row({ className = "", ...props }: ComponentProps<"div">) {
  return (
    <div
      {...props}
      className={`bar flex items-center justify-between gap-2.5 ${className}`}
    />
  );
}

export function EmptyState({ children }: ComponentProps<"div">) {
  return (
    <div className="empty flex flex-1 flex-col items-center justify-center text-center">
      {children}
    </div>
  );
}

export function Segments<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled = false,
  full = false,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  full?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`flex gap-1 rounded-xl bg-slate-100 p-1 ${full ? "w-full" : "w-fit max-[560px]:w-full"}`}
    >
      {options.map((option) => (
        <button
          key={option}
          type="button"
          disabled={disabled}
          aria-pressed={option === value}
          onClick={() => onChange(option)}
          className="min-h-8 flex-1 rounded-lg px-3 text-[13px] text-muted motion-safe:transition-colors hover:text-brand-hover aria-pressed:bg-surface aria-pressed:text-brand aria-pressed:shadow-xs not-focus-visible:outline-none"
        >
          {option}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex justify-start gap-[clamp(12px,4cqi,24px)] border-0 border-b border-solid border-line mb-4 -mt-2 max-[680px]:gap-[clamp(6px,3cqi,12px)]"
    >
      {options.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === value}
          onClick={() => onChange(option)}
          className="min-h-11 whitespace-nowrap border-b-[3px] border-solid border-transparent text-[clamp(11px,3.4cqi,14px)] text-muted motion-safe:transition-colors hover:text-brand aria-pressed:text-brand aria-pressed:border-b-brand not-focus-visible:outline-none"
        >
          {option}
        </button>
      ))}
    </div>
  );
}

export function Avatar({
  name,
  src,
  small = false,
}: {
  name: string;
  src?: string;
  small?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={`grid place-items-center flex-none rounded-full bg-brand-soft font-semibold text-brand ${small ? "split-avatar size-7.5" : "size-10.5"}`}
    >
      {src ? (
        <img className="size-full object-cover rounded-full" src={src} alt="" />
      ) : (
        Array.from(name)[0]?.toUpperCase()
      )}
    </span>
  );
}

const roleColors = {
  ADMIN: "bg-brand-soft text-brand-hover",
  MEMBER: "bg-emerald-50 text-positive",
  GUEST: "bg-slate-100 text-slate-700",
};
export function RoleBadge({ role }: { role: keyof typeof roleColors }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-caption font-medium ${roleColors[role]}`}
    >
      {roleLabel[role]}
    </span>
  );
}

export function Select({
  wrapperClassName = "",
  ...props
}: ComponentProps<"select"> & { wrapperClassName?: string }) {
  return (
    <span className={`relative min-w-0 block ${wrapperClassName}`}>
      <select
        {...props}
        className="w-full appearance-none text-ellipsis rounded-xl py-2 pl-3 pr-9 text-[13px] min-h-11 forced-colors:appearance-auto"
      />
      <ChevronDown
        className="absolute top-1/2 right-3 -translate-y-1/2 pointer-events-none text-muted forced-colors:hidden"
        size={16}
        aria-hidden
      />
    </span>
  );
}
