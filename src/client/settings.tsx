import { SkeletonAvatar } from "./skeletons.tsx";
import { MyContact } from "./emergency-contact.tsx";
import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  ArrowLeftRight,
  ArrowRight,
  BellRing,
  ChevronDown,
  House,
  Link2,
  LogIn,
  MapPin,
  Plus,
  Wallet,
} from "lucide-react";
import { displayDate } from "../shared/dates.ts";
import type { View, Nest, Resident } from "../contracts/nest.ts";
import { Budgets, type BudgetModel } from "./budgets.tsx";
import { PhotoEditor, EditPhoto, type Photo } from "./profile-photo.tsx";
import { Avatar, Button, Card, RoleBadge, Row } from "./ui.tsx";

function DefaultNest({ nests }: { nests: Nest[] }) {
  const [error, warn] = useState(false);
  const [choice, choose] = useState(() => {
    try {
      const saved = localStorage.getItem("hn-default");
      return nests.find((n) => n.id === saved)?.id ?? "";
    } catch {
      return "";
    }
  });
  return (
    <label className="mt-5 gap-1.5 text-body font-semibold">
      Default Nest
      <span className="select-box">
        <select
          aria-label="Default Nest"
          className="text-body font-normal"
          value={choice}
          onChange={(e) => {
            try {
              localStorage.setItem("hn-default", e.target.value);
              choose(e.target.value);
              warn(false);
            } catch {
              warn(true);
            }
          }}
        >
          <option value="">First alphabetically</option>
          {nests.map((s) => (
            <option value={s.id} key={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </span>
      {error ? (
        <small role="alert">This browser blocked saving your preference.</small>
      ) : (
        <small className="font-normal">
          Opens after sign-in on this device.
        </small>
      )}
    </label>
  );
}

type Props = {
  ledger: View;
  current: boolean;
  openNow: () => void;
  showDirectBalances: boolean;
  changeSettlementView: (show: boolean | number | null) => void;
  nest: Nest;
  nests: Nest[];
  me: Resident;
  photo: Photo;
  busy: boolean;
  budgets: BudgetModel;
  monthLabel: string;
  open: (form: string) => void;
  recovery: ReactNode;
};

export function SettingsPage({
  ledger,
  current,
  openNow,
  showDirectBalances,
  changeSettlementView,
  nest,
  nests,
  me,
  photo,
  busy,
  budgets,
  monthLabel,
  open,
  recovery,
}: Props) {
  return (
    <div className="@container">
      <div className="grid gap-4 @[740px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-start">
        <div className="grid gap-4 min-w-0">
          <Card className="flex flex-wrap items-center gap-x-4 gap-y-3 bg-linear-to-r from-brand-soft to-surface">
            <div className="[&>span]:size-15 [&>span]:bg-surface [&>span]:shadow-xs [&>span]:text-2xl">
              {photo.loading && !photo.src ? (
                <SkeletonAvatar size="size-15 skeleton-delay" />
              ) : (
                <Avatar name={me.name} src={photo.src} />
              )}
            </div>
            <div className="flex-1 min-w-24">
              <h2 className="wrap-anywhere">{me.name}</h2>
              <div className="mt-1.5">
                <RoleBadge role={me.role} />
              </div>
            </div>
            <EditPhoto photo={photo} busy={busy} />
          </Card>
          {nest.isAdmin && (
            <Card>
              <h2 id="settlement-display">
                <ArrowLeftRight size={19} className="text-brand" />
                Settlement preferences
              </h2>
              <p className="text-[13px] mt-2">
                Choose who pays whom across the Nest.
              </p>
              <div
                role="radiogroup"
                aria-labelledby="settlement-display"
                className="grid grid-cols-2 gap-2.5 my-4"
              >
                {([false, true] as const).map((direct) => {
                  const title = direct ? "Direct" : "Simplified";
                  return (
                    <label
                      key={title}
                      className="relative cursor-pointer rounded-xl border border-solid border-line p-3 has-checked:border-brand has-checked:bg-brand-soft has-focus-visible:ring-2 has-focus-visible:ring-brand has-focus-visible:ring-offset-2 hover:border-brand"
                    >
                      <input
                        type="radio"
                        aria-label={title}
                        name="settlement-view"
                        className="absolute top-3 right-3 size-4 accent-brand m-0"
                        checked={direct === showDirectBalances}
                        disabled={busy}
                        onChange={() => changeSettlementView(direct)}
                      />
                      <span
                        aria-hidden="true"
                        className="flex items-center gap-0.5 mt-4 mb-2 text-brand"
                      >
                        {(direct ? ["A", "B", "C"] : ["A", "C"]).map(
                          (letter, i) => (
                            <span
                              key={letter}
                              className="inline-flex items-center gap-0.5"
                            >
                              {i > 0 && <ArrowRight size={12} />}
                              <span className="grid size-5 place-items-center rounded-full bg-surface border border-solid border-line text-[11px]">
                                {letter}
                              </span>
                            </span>
                          ),
                        )}
                      </span>
                      <strong className="text-sm">{title}</strong>
                      <small className="mt-1 font-normal leading-relaxed">
                        {direct
                          ? "Pay each person directly."
                          : "Combine debts into fewer transfers."}
                      </small>
                    </label>
                  );
                })}
              </div>
              <small className="leading-relaxed">
                The first payment or credit fixes that month’s method.{" "}
                {ledger.methodFixed &&
                  monthLabel +
                    " uses " +
                    (ledger.direct ? "Direct" : "Simplified") +
                    "."}
              </small>
              <div className="mt-5 pt-4 border-0 border-t border-solid border-line">
                <label className="gap-2">
                  Settlement window
                  <span className="select-box">
                    <select
                      aria-label="Opening day"
                      className="font-normal"
                      value={ledger.settlementDay ?? ""}
                      disabled={busy}
                      onChange={(e) =>
                        changeSettlementView(Number(e.target.value) || null)
                      }
                    >
                      <option value="">Last day of every month</option>
                      {Array.from({ length: 31 }, (_, i) => (
                        <option key={i} value={i + 1}>
                          Day {i + 1} of every month
                        </option>
                      ))}
                    </select>
                  </span>
                </label>
                <small className="mt-2 leading-relaxed">
                  Opens at midnight IST and stays open. Shorter months use their
                  last day.
                </small>
                <Row className="mt-4 flex-wrap gap-2 bg-canvas rounded-xl p-3">
                  <div className="text-sm font-semibold">
                    {monthLabel}
                    <small
                      className={
                        ledger.settlementOpen ? "text-positive mt-1" : "mt-1"
                      }
                    >
                      {ledger.settlementOpen
                        ? "Open"
                        : "Opens " + displayDate(ledger.opensOn)}
                    </small>
                  </div>
                  {current && !ledger.settlementOpen && (
                    <Button
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            "Open settlements for " +
                              monthLabel +
                              " now? This cannot be closed again.",
                          )
                        )
                          openNow();
                      }}
                    >
                      Open now
                    </Button>
                  )}
                </Row>
              </div>
            </Card>
          )}
          <MyContact key={nest.id} nest={nest} me={me} />
          <Card>
            <h2>
              <House size={19} className="text-brand" />
              Nest preferences
            </h2>
            <div className="mt-5">
              <strong className="block text-[16px] wrap-anywhere">
                {nest.name}
              </strong>
              <small className="mt-1 flex gap-1 items-center">
                <MapPin className="shrink-0" size={14} />
                {nest.locality}
              </small>
            </div>
            <dl className="my-4 flex flex-wrap gap-x-10 gap-y-3 text-[13px] [&_dd]:m-0 [&_dd]:mt-1 [&_dd]:font-medium [&_dt]:text-muted">
              <div>
                <dt>Currency</dt>
                <dd>INR (₹)</dd>
              </div>
              <div>
                <dt>Time zone</dt>
                <dd>India Standard Time</dd>
              </div>
            </dl>
            {nests.length > 1 && <DefaultNest nests={nests} />}
            <details className="group">
              <summary className="justify-between text-[13px] font-medium">
                How shared bills are split{" "}
                <ChevronDown className="group-open:rotate-180" size={16} />
              </summary>
              <p className="text-[13px] mb-4">
                Residents share rent, society maintenance, electricity, Wi-Fi,
                and staff costs on the payment date, even when away. Split
                equally or adjust shares, percentages or amounts. Choose
                participants for other purchases.
              </p>
            </details>
            <div className="flex flex-wrap gap-2 [&>button]:gap-2 [&>button]:flex-1 [&>button]:whitespace-nowrap">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => open("create")}
              >
                <Plus size={16} />
                New Nest
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => open("join")}
              >
                <LogIn size={16} />
                Join Nest
              </Button>
            </div>
          </Card>
        </div>
        <div className="grid gap-4 min-w-0">
          <Card>
            <div className="flex flex-wrap items-center gap-2 justify-between">
              <h2>
                <Wallet size={19} className="text-brand" />
                Monthly budgets
              </h2>
              <small>
                {monthLabel}
                {budgets.locked ? " · Finalized" : ""}
              </small>
            </div>
            <Budgets key={budgets.month} model={budgets} />
            <div className="flex items-start gap-2.5 rounded-xl bg-brand-soft text-brand-hover p-3 mt-2 text-[13px] leading-relaxed">
              <BellRing size={16} className="shrink-0 mt-0.5" />
              Warnings appear at 80% and 100% of each limit. You can still save
              expenses.
            </div>
          </Card>
          {[
            "https://hissanest-dev.vercel.app",
            "https://hissanest.vercel.app",
          ].includes(location.origin) && (
            <Card className="py-1">
              <a
                href="/connected-apps"
                className="flex gap-3 py-4 items-center text-ink no-underline hover:text-brand"
              >
                <Link2 size={19} className="text-brand shrink-0" />
                <div>
                  <b>Connected apps</b>
                  <small className="mt-0.5">
                    Manage app access and permissions
                  </small>
                </div>
                <ArrowUpRight className="ml-auto text-muted" size={17} />
              </a>
            </Card>
          )}
        </div>
        {recovery && <Card className="grid gap-3 [&_h3]:m-0">{recovery}</Card>}
      </div>
      {photo.editing && <PhotoEditor photo={photo} />}
    </div>
  );
}
