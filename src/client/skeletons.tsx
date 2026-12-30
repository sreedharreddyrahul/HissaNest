import { lastDay } from "../domain/ledger.ts";
import { type ReactNode, useState } from "react";
import { useDelay } from "./loading.tsx";
import { Logo } from "./logo.tsx";
import { Card } from "./ui.tsx";

// The group announces one status. Individual shapes are purely decorative.
export function SkeletonGroup({
  label,
  children,
  immediate = false,
  className = "",
}: {
  label: string;
  children: ReactNode;
  immediate?: boolean;
  className?: string;
}) {
  const slow = useDelay(5000);
  return (
    <div className={"min-w-0 " + className} data-skeleton-group={label}>
      <span
        role="status"
        className={
          slow
            ? "fixed z-20 bottom-24 left-1/2 -translate-x-1/2 whitespace-nowrap text-caption rounded-xl bg-ink text-surface px-3 py-2 shadow-lg pointer-events-none"
            : "sr-only"
        }
      >
        {slow ? "Taking longer than usual…" : label}
      </span>
      <div
        aria-hidden="true"
        aria-busy="true"
        className={immediate ? "" : "skeleton-delay"}
      >
        {children}
      </div>
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={"skeleton-shape max-w-full " + className}
    />
  );
}
export function SkeletonAvatar({ size = "size-10" }: { size?: string }) {
  return <Skeleton className={"rounded-full shrink-0 " + size} />;
}
function SkeletonText() {
  return (
    <span className="grid grid-cols-1 gap-2 min-w-0 flex-1">
      <Skeleton className="w-3/5 h-3.5" />
      <Skeleton className="w-2/5 h-2.5" />
    </span>
  );
}
function SkeletonMetric() {
  return (
    <div className="grid grid-cols-1 gap-3 min-w-0">
      <Skeleton className="w-20 h-3" />
      <Skeleton className="w-28 h-6" />
    </div>
  );
}
function SkeletonRow({ amount = true }: { amount?: boolean }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <SkeletonAvatar />
      <SkeletonText />
      {amount && <Skeleton className="h-4 w-16" />}
    </div>
  );
}
function SkeletonCard({ children }: { children: ReactNode }) {
  return (
    <Card className="grid grid-cols-1 content-start gap-4">{children}</Card>
  );
}
function SkeletonChart() {
  return (
    <SkeletonCard>
      <div className="flex items-center justify-between gap-4">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-9 w-32 rounded-xl" />
      </div>
      <SkeletonMetric />
      <Skeleton className="h-44 w-full rounded-xl" />
    </SkeletonCard>
  );
}

export function DashboardSkeleton({ month }: { month: string }) {
  const ready = useDelay(150);
  const [compact] = useState(() => {
    try {
      return localStorage.getItem("hn-sidebar") === "compact";
    } catch {
      return false;
    }
  });
  // Keep the existing launch animation visible for fast first reads.
  if (!ready) return null;
  return (
    <SkeletonGroup immediate label="Loading dashboard…">
      <div className="workspace" data-compact={compact}>
        <div className="rail fixed z-5 flex flex-col bg-surface">
          <div className="rail-header">
            <div className="logo">
              <Logo />
            </div>
          </div>
          <div className="flex justify-around items-center h-14 desktop:h-auto desktop:grid desktop:gap-6 desktop:px-3 desktop:mt-4">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="size-5 shrink-0" />
                {!compact && (
                  <Skeleton className="hidden desktop:block h-3.5 w-24" />
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="panel">
          <div className="top">
            <div className="frame">
              <Skeleton className="w-28 h-5" />
              <Skeleton className="ml-auto h-10 w-36 rounded-xl" />
              <SkeletonAvatar size="size-9" />
            </div>
          </div>
          <main className="frame">
            <div className="page-title">
              <div className="grid gap-2 pb-2">
                <h1>Dashboard</h1>
                <Skeleton className="w-44 h-3" />
              </div>
              <div className="flex gap-3 w-full desktop:w-72">
                <Skeleton className="flex-1 h-11 rounded-xl" />
                <Skeleton className="flex-1 h-11 rounded-xl" />
              </div>
            </div>
            <section className="summary">
              <div className="summary-metrics">
                <SkeletonMetric />
                <SkeletonMetric />
                <SkeletonMetric />
              </div>
              <Skeleton className="ml-5 mb-5 w-32 h-9 rounded-full" />
            </section>
            <div className="mt-4">
              <SkeletonChart />
            </div>
            <div className="overview">
              <Card>
                <Skeleton className="h-4 w-32" />
                <SkeletonRow />
                <SkeletonRow />
                <SkeletonRow />
              </Card>
              <SkeletonCard>
                <Skeleton className="h-4 w-32" />
                <div className="flex gap-1">
                  {Array.from(
                    { length: Number(lastDay(month + "-01").slice(-2)) },
                    (_, i) => (
                      <Skeleton key={i} className="h-8 flex-1" />
                    ),
                  )}
                </div>
                <Skeleton className="w-2/3 h-4" />
              </SkeletonCard>
            </div>
          </main>
        </div>
      </div>
    </SkeletonGroup>
  );
}

export function StaffSkeleton() {
  return (
    <SkeletonGroup label="Loading staff…">
      <div className="@container grid gap-5">
        <div className="grid gap-3 @[530px]:grid-cols-3 @max-[530px]:bg-surface @max-[530px]:rounded-card @max-[530px]:border @max-[530px]:border-solid @max-[530px]:border-line @max-[530px]:p-4">
          {[0, 1, 2].map((i) => (
            <Card
              key={i}
              className="@max-[530px]:p-0! @max-[530px]:shadow-none @max-[530px]:border-0"
            >
              <div className="flex justify-between gap-3 items-center min-h-7 @[530px]:flex-col @[530px]:items-start">
                <Skeleton className="w-24 h-3" />
                <Skeleton className="w-28 h-6" />
              </div>
            </Card>
          ))}
        </div>
        <div className="flex gap-3 flex-wrap">
          <Skeleton className="h-10 w-full @[530px]:w-60 rounded-xl" />
          <Skeleton className="h-11 min-w-36 flex-1 rounded-xl" />
          <Skeleton className="h-11 w-28 rounded-xl" />
        </div>
        <div className="grid gap-4 @[780px]:grid-cols-2">
          {[0, 1].map((i) => (
            <SkeletonCard key={i}>
              <SkeletonRow amount={false} />
              <div className="grid grid-cols-3 gap-4">
                <SkeletonMetric />
                <SkeletonMetric />
                <SkeletonMetric />
              </div>
              <div className="grid grid-cols-7 gap-1">
                {Array.from({ length: 7 }, (_, day) => (
                  <Skeleton key={day} className="h-8" />
                ))}
              </div>
              <Skeleton className="h-9 w-2/3 rounded-xl" />
            </SkeletonCard>
          ))}
        </div>
      </div>
    </SkeletonGroup>
  );
}

export function BudgetSkeleton({
  dashboard,
  personalOnly,
}: {
  dashboard: boolean;
  personalOnly: boolean;
}) {
  return (
    <SkeletonGroup
      label="Loading budgets…"
      className={dashboard ? "mt-4" : "mt-2"}
    >
      <div
        className={`grid gap-4 ${dashboard && !personalOnly ? "min-[761px]:grid-cols-2" : ""}`}
      >
        {Array.from({ length: personalOnly ? 1 : 2 }, (_, i) =>
          dashboard ? (
            <SkeletonCard key={i}>
              <SkeletonMetric />
              <Skeleton className="h-2 rounded-full" />
              <Skeleton className="w-2/5 h-3" />
            </SkeletonCard>
          ) : (
            <SkeletonRow key={i} />
          ),
        )}
      </div>
    </SkeletonGroup>
  );
}

export function ListSkeleton({
  label,
  count = 3,
  amount = true,
}: {
  label: string;
  count?: number;
  amount?: boolean;
}) {
  return (
    <SkeletonGroup label={label}>
      <div className="divide-y divide-line">
        {Array.from({ length: count }, (_, i) => (
          <SkeletonRow key={i} amount={amount} />
        ))}
      </div>
    </SkeletonGroup>
  );
}
export function DetailSkeleton({ label }: { label: string }) {
  return (
    <SkeletonGroup label={label}>
      <div className="grid gap-4 py-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid gap-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-9 rounded-xl" />
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}
export function AlertSkeleton() {
  return (
    <SkeletonGroup label="Loading alerts…" className="px-5 sm:px-6">
      <Skeleton className="h-4 w-36 my-4" />
      {[0, 1].map((i) => (
        <div key={i} className="pb-5">
          <SkeletonRow />
          <div className="flex justify-between items-center">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="w-32 h-10 rounded-xl" />
          </div>
        </div>
      ))}
    </SkeletonGroup>
  );
}

export function SkeletonLine({
  label,
  width = "w-40",
}: {
  label: string;
  width?: string;
}) {
  const slow = useDelay(5000);
  return (
    <span role="status" className="block max-w-full">
      {slow ? (
        "Taking longer than usual…"
      ) : (
        <>
          <span className="sr-only">{label}</span>
          <Skeleton className={`skeleton-delay h-3 ${width}`} />
        </>
      )}
    </span>
  );
}
