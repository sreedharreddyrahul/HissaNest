import { useEffect, useId, useRef, useState } from "react";
import { LogOut, UserRound } from "lucide-react";

type Props = {
  photo?: string;
  name?: string;
  role?: string;
  busy: boolean;
  signOut: () => void;
};

export function Profile({ photo, name, role, busy, signOut }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const initials = name
    ?.trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toUpperCase();

  useEffect(() => {
    if (!open) return;
    function outside(event: Event) {
      if (event.target instanceof Node && !root.current?.contains(event.target))
        setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div className="profile" ref={root}>
      <button
        type="button"
        ref={trigger}
        className="profile-trigger has-[img]:p-0 [&_img]:size-full [&_img]:rounded-full [&_img]:object-cover"
        aria-label={name ? "Profile for " + name : "Profile"}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        {photo ? (
          <img src={photo} alt="" />
        ) : (
          initials || <UserRound size={20} aria-hidden />
        )}
      </button>
      {open && (
        <div
          className="absolute right-0 top-[calc(100%+10px)] z-6 w-[min(224px,88vw)] rounded-2xl border border-solid border-line bg-surface p-1.5 shadow-float [&>div]:wrap-anywhere [&>div]:p-3 [&>small]:mt-1 [&>button]:w-full [&>button]:text-negative [&>button]:rounded-control [&>button]:justify-start [&>button]:p-3 [&>button:hover]:bg-rose-50"
          id={id}
        >
          <div>
            <b>{name || "My account"}</b>
            {role && <small>{role}</small>}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              trigger.current?.focus();
              signOut();
            }}
          >
            <LogOut size={17} aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
