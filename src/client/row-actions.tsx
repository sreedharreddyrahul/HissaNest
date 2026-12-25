import { useId, useRef, type ReactNode } from "react";
import { EllipsisVertical } from "lucide-react";
export function RowActions({
  label,
  busy,
  children,
}: {
  label: string;
  busy: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = () => {
    menu.current?.hidePopover();
    trigger.current?.focus();
  };
  return (
    <div className="row-actions ml-auto">
      <button
        ref={trigger}
        disabled={busy}
        aria-label={"Actions for " + label}
        popoverTarget={id}
      >
        <EllipsisVertical size={21} aria-hidden />
      </button>
      <div
        id={id}
        ref={menu}
        popover="auto"
        className="row-options fixed inset-auto m-0 max-h-[80dvh] rounded-xl border border-solid border-line p-1.5 bg-surface text-ink shadow-float"
        onClick={close}
        role="group"
        aria-label={label + " actions"}
        onBeforeToggle={(event) => {
          if (event.newState !== "open" || !trigger.current) return;
          const anchor = trigger.current.getBoundingClientRect(),
            box = event.currentTarget.style;
          box.right = Math.max(8, window.innerWidth - anchor.right) + "px";
          const above =
            window.innerHeight - anchor.bottom < 190 && anchor.top > 190;
          box.top = above ? "auto" : anchor.bottom + 4 + "px";
          box.bottom = above
            ? window.innerHeight - anchor.top + 4 + "px"
            : "auto";
        }}
      >
        {children}
      </div>
    </div>
  );
}
