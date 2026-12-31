import { createContext, useContext, useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";

// Keep page operations separate from modal work and periodic background reads.
export const labels = {
  update: "Updating Nest…",
  initialize: "Loading Nest…",
  signIn: "Signing in…",
  restore: "Restoring…",
  check: "Checking…",
  join: "Joining…",
  create: "Creating…",
  month: "Loading month…",
  signOut: "Signing out…",
  openSettlements: "Opening settlements…",
  removeExpense: "Deleting expense…",
  recordPayment: "Recording payment…",
  save: "Saving…",
  availability: "Saving availability…",
  refresh: "Refreshing…",
} as const;
export type Operation = keyof typeof labels;
export const PageActivity = createContext<Operation | undefined>(undefined);
export const SheetBusy = createContext(false);

export function Spinner() {
  return (
    <LoaderCircle
      aria-hidden="true"
      size={16}
      className="shrink-0 motion-safe:animate-spin"
    />
  );
}

export function useDelay(ms: number) {
  const [ready, set] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => set(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return ready;
}

export function LoadingState({ children }: { children: string }) {
  const slow = useDelay(5000);
  return (
    <span
      role="status"
      className="inline-flex items-center gap-2 text-body text-muted"
    >
      <Spinner />
      {slow ? "Taking longer than usual…" : children}
    </span>
  );
}

export function PageProgress() {
  const operation = useContext(PageActivity);
  const label = operation && labels[operation];
  return label ? <ProgressBar key={label} label={label} /> : null;
}

export function ProgressBar({ label }: { label: string }) {
  const visible = useDelay(150);
  const slow = useDelay(5000);
  if (!visible) return null;
  return (
    <div className="sticky top-0 z-20 h-0 pointer-events-none">
      <div className="h-0.5 overflow-hidden bg-brand-soft" aria-hidden="true">
        <div className="nest-progress h-full bg-brand" />
      </div>
      <span
        role="status"
        className={
          slow
            ? "fixed bottom-24 left-1/2 -translate-x-1/2 bg-ink text-white rounded-xl px-3 py-2 shadow-lg text-caption whitespace-nowrap"
            : "sr-only"
        }
      >
        {slow ? "Taking longer than usual…" : label}
      </span>
    </div>
  );
}
