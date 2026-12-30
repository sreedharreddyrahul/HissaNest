import { SkeletonAvatar } from "./skeletons.tsx";
import { useContacts } from "./emergency-contact.tsx";
import { AvailabilitySummary } from "./availability-summary.tsx";
import { useState, type ReactNode } from "react";
import { Info, Search, Phone } from "lucide-react";
import type { Nest, Resident, View } from "../contracts/nest.ts";
import { displayDate } from "../shared/dates.ts";
import { Avatar, Button, Card, RoleBadge } from "./ui.tsx";
import { money } from "./money.ts";

function Availability({ person, days }: { person: Resident; days: string }) {
  // Other people expose aggregate counts only. Exclude days outside the stay.
  const active = days.replaceAll("-", "");
  if (!active) return <small>Outside this month</small>;
  if (person.home === undefined)
    return <AvailabilitySummary days={active} compact />;
  const unknown = Math.max(0, active.length - person.home - person.away);
  const grouped =
    "H".repeat(person.home) + "A".repeat(person.away) + "?".repeat(unknown);
  return <AvailabilitySummary days={grouped} compact />;
}

type Props = {
  nest: Nest;
  members: Resident[];
  expenses: View["expenses"];
  photo?: string;
  daysForMember: (person: Resident) => string;
  actions: (person: Resident) => ReactNode;
};

export function Nestmates({
  nest,
  members,
  expenses,
  photo,
  daysForMember,
  actions,
}: Props) {
  const [group, setGroup] = useState<"All" | "Residents" | "Guests">("All");
  const [query, setQuery] = useState("");
  const contacts = useContacts(nest);
  const guests = members.filter((m) => m.role === "GUEST").length;
  const groups = {
    All: members.length,
    Residents: members.length - guests,
    Guests: guests,
  };
  const search = query.trim().toLowerCase();
  const visible = members.filter((m) => {
    const category = m.role === "GUEST" ? "Guests" : "Residents";
    return (
      (group === "All" || group === category) &&
      m.name.toLowerCase().includes(search)
    );
  });
  const shares = new Map<string, number>();
  for (const expense of expenses) {
    for (const [id, amount] of Object.entries(expense.shares))
      shares.set(id, (shares.get(id) ?? 0) + amount);
  }
  return (
    <Card id="nestmates" className="@container">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5">
        <div
          role="group"
          aria-label="Filter nestmates"
          className="flex rounded-xl bg-canvas p-1 gap-1 max-[540px]:w-full"
        >
          {(["All", "Residents", "Guests"] as const).map((label) => (
            <button
              key={label}
              type="button"
              aria-pressed={group === label}
              onClick={() => setGroup(label)}
              className="flex-1 gap-1.5 rounded-lg px-3 py-2 text-body font-medium text-muted hover:text-brand aria-pressed:text-brand aria-pressed:bg-surface aria-pressed:shadow-sm max-[540px]:px-1 max-[540px]:text-caption"
            >
              {label}
              <span className="text-caption">{groups[label]}</span>
            </button>
          ))}
        </div>
        <label className="relative min-w-0 grow max-w-72 max-[760px]:max-w-none">
          <Search
            aria-hidden
            size={17}
            className="absolute top-1/2 left-3.5 -translate-y-1/2 text-muted pointer-events-none"
          />
          <input
            type="search"
            aria-label="Search nestmates"
            placeholder="Search nestmates"
            className="bg-canvas text-body pl-10 py-2.5 border-line"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <div className="hidden @[660px]:grid grid-cols-[1.25fr_1fr_0.65fr_40px] gap-4 border-0 border-y border-solid border-line py-3 text-caption text-muted font-medium">
        <span>Nestmate</span>
        <span>Availability</span>
        <span className="text-right">Monthly share</span>
      </div>
      {!contacts.status && !contacts.failed && (
        <span className="sr-only" role="status">
          Checking emergency contacts…
        </span>
      )}
      {contacts.failed && (
        <Button variant="link" onClick={contacts.retry}>
          Couldn’t load emergency contacts. Retry
        </Button>
      )}
      {contacts.dialog}
      <ul className="m-0 list-none p-0 tabular-nums">
        {visible.map((m) => {
          const self = m.id === nest.me;
          return (
            <li
              key={m.id}
              className="grid items-center gap-4 py-5 border-0 border-b border-solid border-line grid-cols-[minmax(0,1fr)_auto] @[660px]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,0.65fr)_40px]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={m.name} src={self ? photo : undefined} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <b className="text-body font-semibold wrap-anywhere">
                      {m.name}
                      {self ? " (you)" : ""}
                    </b>
                    <RoleBadge role={m.role} />
                    {!contacts.status && !contacts.failed && (
                      <SkeletonAvatar size="size-9 skeleton-delay" />
                    )}
                    {contacts.status?.has(m.id) && (
                      <button
                        type="button"
                        title="Emergency contact"
                        aria-label={"Emergency contact for " + m.name}
                        className={
                          "size-9 rounded-full hover:bg-brand-soft " +
                          (contacts.status.get(m.id)
                            ? "text-brand bg-brand-soft"
                            : "text-muted")
                        }
                        onClick={() => contacts.select(m)}
                      >
                        <Phone size={17} />
                      </button>
                    )}
                  </div>
                  <small className="mt-1">
                    {m.end
                      ? "Ended " + displayDate(m.end)
                      : !m.linked
                        ? "Invitation pending"
                        : "Start date " + displayDate(m.start)}
                  </small>
                </div>
              </div>
              <div className="col-span-2 @[660px]:col-span-1">
                <Availability person={m} days={daysForMember(m)} />
              </div>
              <div className="flex items-center justify-between col-span-2 @[660px]:col-span-1 @[660px]:justify-end gap-2">
                <small className="@[660px]:hidden">Monthly share</small>
                <span className="text-body font-semibold wrap-anywhere text-right">
                  {money(shares.get(m.id) ?? 0)}
                </span>
              </div>
              <div className="col-start-2 row-start-1 @[660px]:col-start-4 @[660px]:row-auto">
                {actions(m)}
              </div>
            </li>
          );
        })}
      </ul>
      {!visible.length && (
        <div className="py-8 text-center">
          <p>No matching nestmates</p>
          <Button
            variant="link"
            onClick={() => {
              setGroup("All");
              setQuery("");
            }}
          >
            Clear filters
          </Button>
        </div>
      )}
      {visible.some((m) => m.id !== nest.me) && (
        <small className="mt-4">
          Each segment represents one day. Your days follow calendar order.
          Other nestmates’ days are grouped by status.
        </small>
      )}
      {nest.isAdmin && members.length === 1 && (
        <p className="mt-4">
          You’re the first resident. Use <b>Invite to Nest</b> to invite
          someone.
        </p>
      )}
      <div className="mt-5 flex items-start gap-2.5 rounded-xl bg-brand-soft p-3.5 text-brand-hover">
        <Info size={16} aria-hidden className="mt-0.5 shrink-0" />
        <p className="text-[13px] text-brand-hover">
          Residents share rent, maintenance, electricity, Wi-Fi, maid and cook
          costs even when away. Unknown days remain unconfirmed.
        </p>
      </div>
    </Card>
  );
}
