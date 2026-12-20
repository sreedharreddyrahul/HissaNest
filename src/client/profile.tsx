import { EditPhoto, type Photo } from "./profile-photo.tsx";
import { useEffect, useId, useRef, useState } from "react";
import { LogOut, UserRound } from "lucide-react";

type Props = {
  photo: Photo;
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
        className="profile-trigger"
        aria-label={name ? "Profile for " + name : "Profile"}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        {photo.src ? (
          <img src={photo.src} alt="" />
        ) : (
          initials || <UserRound size={20} aria-hidden />
        )}
      </button>
      {open && (
        <div className="profile-card" id={id}>
          <div>
            <b>{name || "My account"}</b>
            {role && <small>{role}</small>}
          </div>
          <EditPhoto
            photo={photo}
            busy={busy}
            closeMenu={() => {
              setOpen(false);
              trigger.current?.focus();
            }}
          />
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
