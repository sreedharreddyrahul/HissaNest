import { Spinner } from "./loading.tsx";
import { Activity, type Step } from "./chat-activity.tsx";
import { readChat } from "./chat-stream.ts";
import { Fragment, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Sparkles,
  ArrowUp,
  ArrowUpRight,
  X,
  RotateCcw,
  Square,
  ReceiptText,
  Users,
  CalendarDays,
} from "lucide-react";
import type { ChatRequest } from "../contracts/chat.ts";

type Props = {
  stay: string;
  name: string;
  month: string;
  disabled: boolean;
};
type Line = {
  role: "user" | "assistant";
  content: string;
  sources?: string[];
  steps?: Step[];
};
const questions = [
  [ReceiptText, "How much was my share?"],
  [Users, "Who owes whom this month?"],
  [CalendarDays, "Which days are still unconfirmed?"],
] as const;
const errors: Record<number, string> = {
  400: "Check your message and try again.",
  401: "Please sign in again.",
  403: "Access denied. Check your Nest and try again.",
  409: "The month changed. Refresh before trying again.",
  413: "That request is too large. Try a shorter question.",
  424: "Free models are busy. Try again or use a suggested question.",
  422: "I couldn’t complete that request. Try one specific bill, date or person.",
  429: "Chat limit reached. Please try again later.",
  502: "The model is unavailable. Please try again later.",
  504: "That took too long. Try a narrower question.",
};
export function NestChat({ stay, month, name, disabled }: Props) {
  const [config, setConfig] = useState<{ enabled: boolean }>();
  const [checking, check] = useState(false);
  const [lines, setLines] = useState<Line[]>([]),
    [input, setInput] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [draft, setDraft] = useState<string[]>([]);
  const follow = useRef(true);
  function activity(update: (steps: Step[]) => Step[]) {
    setLines((prev) => {
      const index = prev.findLastIndex((line) => line.role === "user");
      return prev.map((line, i) =>
        i === index ? { ...line, steps: update(line.steps ?? []) } : line,
      );
    });
  }
  function interrupt(error: "Failed" | "Stopped") {
    activity((steps) =>
      steps.map((s) => (s.result || s.error ? s : { ...s, error })),
    );
  }

  const dialog = useRef<HTMLDialogElement>(null),
    area = useRef<HTMLTextAreaElement>(null),
    log = useRef<HTMLDivElement>(null),
    controller = useRef<AbortController | null>(null);
  useEffect(() => {
    controller.current?.abort();
    controller.current = null;
    setLines([]);
    setDraft([]);
    setError("");
    setBusy(false);
  }, [stay, month]);
  useEffect(() => {
    const ac = new AbortController();
    const timer = setTimeout(() => check(true), 150);
    fetch("/api/chat", {
      signal: AbortSignal.any([ac.signal, AbortSignal.timeout(20000)]),
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => {
        if (c?.enabled) setConfig(c);
      })
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer);
        if (!ac.signal.aborted) check(false);
      });
    return () => {
      clearTimeout(timer);
      ac.abort();
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    const el = log.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
    if (follow.current && !busy && dialog.current?.open) area.current?.focus();
  }, [lines, busy, error, draft]);
  const latest = lines.at(-1);
  const current = latest?.role === "user" ? latest.steps?.at(-1) : undefined;
  if (!config?.enabled)
    return checking ? (
      <span
        role="status"
        className="inline-flex gap-1.5 items-center text-muted text-caption"
      >
        <Spinner />
        Checking Ask Nest…
      </span>
    ) : null;
  function clear() {
    setLines([]);
    setInput("");
    setError("");
  }
  async function submit() {
    if (controller.current || !input.trim()) return;
    const ac = new AbortController();
    controller.current = ac;
    follow.current = true;
    setBusy(true);
    setError("");
    const context = { stay, month: month + "-01" };
    const request: ChatRequest = {
      ...context,
      standardRoute: true,
      action: "ask",
      turn: crypto.randomUUID(),
      message: input.trim(),
      history: lines.slice(-6).map(({ role, content }) => ({
        role,
        content: content.slice(0, 2500),
      })),
    };
    setLines((prev) => [...prev, { role: "user", content: input.trim() }]);
    setInput("");
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          accept: "application/x-ndjson",
          "content-type": "application/json",
          "x-hissanest": "1",
        },
        body: JSON.stringify(request),
        signal: AbortSignal.any([ac.signal, AbortSignal.timeout(50000)]),
      });
      const event = await readChat(res, (part) => {
        if (part.type === "delta") setDraft((parts) => [...parts, part.text]);
        else if (part.type === "tool") {
          setDraft([]);
          activity((steps) => [...steps, { step: part.step, name: part.name }]);
        } else
          activity((steps) =>
            steps.map((s, i) =>
              i === steps.length - 1 &&
              s.step === part.step &&
              s.name === part.name
                ? { ...s, result: part }
                : s,
            ),
          );
      });
      ac.signal.throwIfAborted();
      if (event.type === "error") {
        interrupt("Failed");
        setError(
          errors[event.status] ?? "Ask Nest is unavailable. Try again later.",
        );
        return;
      }
      const data = event.reply;
      setLines((prev) => [
        ...prev.slice(-39),
        {
          role: "assistant",
          content: data.text,
          sources: data.sources,
        },
      ]);
    } catch {
      if (controller.current !== ac) return;
      interrupt(ac.signal.aborted ? "Stopped" : "Failed");
      setError(
        ac.signal.aborted ? "Stopped." : "Connection interrupted. Try again.",
      );
    } finally {
      if (controller.current === ac) {
        setDraft([]);
        setBusy(false);
        controller.current = null;
      }
    }
  }
  return (
    <>
      <button
        type="button"
        className="inline-flex items-center rounded-full px-3.5 py-2.5 text-brand-hover font-semibold whitespace-nowrap gap-1.5 bg-linear-to-r from-brand-soft to-emerald-50 border border-solid border-violet-200 hover:border-violet-400 hover:shadow-sm"
        disabled={disabled}
        onClick={() => {
          dialog.current?.showModal();
          area.current?.focus();
        }}
      >
        <Sparkles size={17} />
        Ask Nest
      </button>
      {createPortal(
        <dialog className="nest-chat" ref={dialog} aria-labelledby="chat-title">
          <div className="chat-head flex items-center gap-2.5 border-0 border-b border-solid border-line [&>div]:min-w-0 [&>div]:flex-1 [&_small]:truncate">
            <span className="chat-star bg-linear-to-br from-violet-400 to-brand-hover">
              <Sparkles size={22} />
            </span>
            <div>
              <h2 id="chat-title">Ask Nest</h2>
              <small>
                {name} ·{" "}
                {new Date(month + "-01T12:00:00Z").toLocaleDateString("en-IN", {
                  month: "long",
                  year: "numeric",
                })}
              </small>
            </div>
            <button
              aria-label="Clear conversation"
              title="Clear conversation"
              disabled={busy}
              onClick={clear}
            >
              <RotateCcw size={17} />
            </button>
            <button
              aria-label="Close chat"
              onClick={() => dialog.current?.close()}
            >
              <X size={20} />
            </button>
          </div>
          <div
            className="chat-log overflow-y-auto overscroll-contain bg-linear-to-b from-violet-50 to-white wrap-anywhere leading-normal"
            ref={log}
            onScroll={(e) => {
              const el = e.currentTarget;
              follow.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 48;
            }}
            onClickCapture={(e) => {
              if (e.target instanceof Element && e.target.closest("summary"))
                follow.current = false;
            }}
            role="log"
            aria-label="Conversation"
          >
            {!lines.length && (
              <div className="chat-welcome pt-[6%] px-[2%]">
                <h3>
                  What would you like
                  <br />
                  to check?
                </h3>
                <p>
                  Ask about this month’s bills, balances or availability. Ask
                  Nest is read-only. These suggestions work even when AI is
                  busy.
                </p>
                {questions.map(([Icon, q]) => (
                  <button
                    key={q}
                    onClick={() => {
                      setInput(q);
                      area.current?.focus();
                    }}
                  >
                    <Icon size={17} />
                    {q}
                    <ArrowUpRight size={16} />
                  </button>
                ))}
              </div>
            )}
            {lines.map((line, i) => (
              <Fragment key={i}>
                <div className={"chat-line " + line.role}>
                  <p>
                    {line.role === "assistant"
                      ? line.content
                          .split(/(\*\*[^*\n]+\*\*)/g)
                          .map((part, index) =>
                            index % 2 ? (
                              <strong key={index}>{part.slice(2, -2)}</strong>
                            ) : (
                              part
                            ),
                          )
                      : line.content}
                  </p>
                  {line.sources?.length === 0 && (
                    <small>AI reply · No Nest data checked</small>
                  )}
                </div>
                {!!line.steps?.length && <Activity steps={line.steps} />}
              </Fragment>
            ))}
            {busy && draft.length > 0 && (
              <div className="chat-line assistant streaming" aria-live="off">
                <p>
                  {draft.map((part, i) => (
                    <span key={i}>{part}</span>
                  ))}
                </p>
              </div>
            )}
            {busy &&
              !draft.length &&
              (!current || current.result || current.error) && (
                <p
                  role="status"
                  className="chat-working inline-flex items-center gap-2"
                >
                  <Spinner />
                  <span className="tool-shine">
                    {current?.result ? "Preparing answer…" : "Thinking…"}
                  </span>
                </p>
              )}
            {error && (
              <p className="chat-error mt-2.5 text-negative" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="chat-foot px-4 pt-3 pb-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <textarea
                ref={area}
                rows={2}
                maxLength={1500}
                aria-label="Message Ask Nest"
                placeholder="Ask about your Nest…"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    void submit();
                  }
                }}
              />
              {busy ? (
                <button
                  type="button"
                  aria-label="Stop response"
                  onClick={() => controller.current?.abort()}
                >
                  <Square size={14} />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  aria-label="Send message"
                >
                  <ArrowUp size={19} />
                </button>
              )}
            </form>
            <small>
              Ask Nest uses free models through OpenRouter. Providers may retain
              recent messages and relevant Nest data.
            </small>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  );
}
