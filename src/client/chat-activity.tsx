import {
  Check,
  ChevronRight,
  CircleAlert,
  CircleDashed,
  Clock3,
  FileSearch,
  LoaderCircle,
  Wrench,
} from "lucide-react";
import type { ChatReply, ToolResult, TraceRow } from "../contracts/chat.ts";
import "./chat-activity.css";

export type Step = {
  step: number;
  name: string;
  result?: ToolResult;
  error?: "Stopped" | "Failed";
  decision?: ChatReply["status"];
};
const titles: Record<string, [string, string]> = {
  get_month_summary: ["Checking month summary", "Checked month summary"],
  list_expenses: ["Searching expenses", "Searched expenses"],
  get_expense: ["Reading bill", "Read bill"],
  list_merchants: ["Searching merchants", "Searched merchants"],
  list_stays: ["Checking Nest", "Checked Nest"],
  list_housemates: ["Checking housemates", "Checked housemates"],
  get_balances: ["Checking balances", "Checked balances"],
  list_settlements: ["Checking settlements", "Checked settlements"],
  get_my_availability: ["Reading your calendar", "Read your calendar"],
  get_availability_summary: ["Checking availability", "Checked availability"],
  preview_expense_split: ["Calculating shares", "Calculated shares"],
  request_add_expense: ["Preparing expense", "Prepared expense"],
  request_update_expense: ["Preparing edit", "Prepared edit"],
  request_availability_update: [
    "Preparing calendar update",
    "Prepared calendar update",
  ],
  request_record_payment: [
    "Preparing payment record",
    "Prepared payment record",
  ],
};
const decisions = {
  APPLIED: "Saved",
  REJECTED: "Rejected",
  EXPIRED: "Expired",
  STALE: "Out of date",
};
function label(s: Step) {
  if (s.error)
    return (titles[s.name]?.[0] ?? "Tool call") + " · " + s.error.toLowerCase();
  return titles[s.name]?.[s.result ? 1 : 0] ?? s.name;
}
function Rows({ rows }: { rows: TraceRow[] }) {
  return (
    <dl>
      {rows.map(([key, value], i) => (
        <div key={i}>
          <dt>{key}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
function ToolCard({ step: s }: { step: Step }) {
  const r = s.result;
  return (
    <div className="tool-card">
      <div className="tool-caption">
        <code>{s.name}</code>
        {r && <time>{duration(r.ms)}</time>}
      </div>
      {r ? (
        <>
          <b>Input</b>
          <Rows rows={r.input} />
          <b>Output</b>
          <Rows rows={r.output} />
          {s.decision && <Rows rows={[["Decision", decisions[s.decision]]]} />}
        </>
      ) : (
        <small>
          {s.error ? "No result returned." : "Waiting for HissaNest…"}
        </small>
      )}
    </div>
  );
}
function duration(ms: number) {
  return ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(1) + " s";
}
export function Activity({ steps }: { steps: Step[] }) {
  const last = steps.at(-1)!;
  const active = !last.error && !last.result;
  const approval = last.decision
    ? decisions[last.decision]
    : last.name.startsWith("request_") && last.result
      ? "Awaiting review"
      : null;
  const summary =
    active || last.error || steps.length === 1
      ? label(last)
      : steps.length + " tool calls";
  const Icon = active
    ? LoaderCircle
    : last.error
      ? CircleAlert
      : steps.length > 1
        ? Wrench
        : FileSearch;
  return (
    <details className="chat-activity">
      <summary>
        <Icon size={15} className={active ? "tool-spin" : ""} aria-hidden />
        <span className={active ? "tool-shine" : ""}>{summary}</span>

        {approval && <span className="tool-badge">{approval}</span>}
        <ChevronRight className="tool-chevron" size={14} aria-hidden />
      </summary>
      {steps.length === 1 ? (
        <ToolCard step={last} />
      ) : (
        <div className="tool-timeline">
          {steps.map((s, index) => {
            const r = s.result;
            const State = s.error
              ? CircleAlert
              : !r
                ? LoaderCircle
                : s.name.startsWith("request_") && !s.decision
                  ? Clock3
                  : s.decision && s.decision !== "APPLIED"
                    ? CircleDashed
                    : Check;
            return (
              <details key={index} className="tool-step">
                <summary>
                  <span
                    className={
                      "tool-node " + (s.error ? "bad" : r ? "ready" : "")
                    }
                  >
                    <State
                      size={13}
                      className={!r && !s.error ? "tool-spin" : ""}
                    />
                  </span>
                  <span>{label(s)}</span>
                  {r && <time>{duration(r.ms)}</time>}
                  <ChevronRight className="tool-chevron" size={14} />
                </summary>
                <ToolCard step={s} />
              </details>
            );
          })}
        </div>
      )}
    </details>
  );
}
