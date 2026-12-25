// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ShieldCheck } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { api, errorText, type Message, useSave, useTools } from "../lib/api.ts";
import { clock } from "../lib/time.ts";
import { Button } from "../ui/button.tsx";

type Action = Message["actions"][number];

const STATES: Record<Exclude<Action["status"], "waiting">, { text: string; dot: string }> = {
  running: { text: "Running", dot: "bg-blue animate-pulse" },
  done: { text: "Done", dot: "bg-success" },
  failed: { text: "Did not work", dot: "bg-danger" },
  unknown: { text: "May have happened. Check before trying again", dot: "bg-warning" },
  declined: { text: "You declined", dot: "bg-ink-tertiary" },
  expired: { text: "Expired. Nothing was done", dot: "bg-ink-tertiary" },
};

export const readable = (tool: string) => tool.replace(/[_-]+/g, " ");

/** What the owner is about to allow, whole and unshortened. */
function Input({ input }: { input: Action["input"] }) {
  const entries = Object.entries(input);
  if (entries.length === 0) return <p className="text-ink-secondary">No further details.</p>;
  return (
    <dl className="space-y-1.5">
      {entries.map(([name, value]) => (
        <div key={name}>
          <dt className="text-ink-tertiary">{readable(name)}</dt>
          <dd className="whitespace-pre-wrap wrap-anywhere">
            {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Says so when there is more to read, because the owner allows all of it. */
function Whole({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(false);
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const look = () => setMore(element.scrollHeight - element.scrollTop - element.clientHeight > 4);
    look();
    const observer = new ResizeObserver(look);
    observer.observe(element);
    element.addEventListener("scroll", look, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", look);
    };
  }, []);
  return (
    <div className="mt-2.5 rounded-xl bg-ink/[0.045] font-mono text-label">
      <div
        ref={box}
        className={`thin-scroll overflow-y-auto px-3 py-2 ${tall ? "max-h-[50dvh]" : "max-h-52"} ${more ? "[mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)]" : ""}`}
      >
        {children}
      </div>
      {more ? (
        <div className="flex items-center gap-3 px-3 pt-1 pb-2 font-sans">
          <span className="text-ink-secondary">There is more below</span>
          {tall ? null : (
            <Button variant="link" className="h-auto p-0 text-label" onClick={() => setTall(true)}>
              Show all
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** What became of the actions in a message. The ones that wait are above the text box. */
export function Actions({ message }: { message: Message }) {
  const settled = message.actions.flatMap((action) =>
    action.status === "waiting" ? [] : [{ ...action, state: STATES[action.status] }],
  );
  return settled.map(({ id, source, tool, input, state }) => (
    <details key={id} className="group/action mt-1.5 max-w-[35rem] text-body-sm">
      <summary className="flex min-h-7 cursor-pointer list-none items-center gap-2 rounded-lg px-1 text-ink-secondary outline-none hover:text-ink focus-visible:outline-2 focus-visible:outline-focus">
        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${state.dot}`} />
        <span className="truncate">
          {readable(source)}: {readable(tool)}
        </span>
        <span className="shrink-0 text-ink-tertiary">{state.text}</span>
        <ChevronDown
          aria-hidden="true"
          className="size-3.5 shrink-0 group-open/action:rotate-180"
        />
      </summary>
      <div className="mt-1 rounded-xl bg-ink/[0.045] px-3 py-2 font-mono text-label">
        <Input input={input} />
      </div>
    </details>
  ));
}

/** Everything that waits for the owner in this chat, the oldest first. */
export function useWaiting(threadId: string) {
  const { data } = useQuery({
    queryKey: ["messages", threadId],
    queryFn: () => api.messages.list({ threadId }),
  });
  return (data?.messages ?? []).flatMap((message) =>
    message.actions
      .filter(({ status }) => status === "waiting")
      .map((action) => ({ ...action, bot: message.authorName })),
  );
}

export function ApprovalBar({ waiting }: { waiting: ReturnType<typeof useWaiting> }) {
  const [action] = waiting;
  const [open, setOpen] = useState(true);
  const tools = useTools();
  const approve = useSave((id: string) => api.approvals.approve({ id }));
  const decline = useSave((id: string) => api.approvals.decline({ id }));
  const source = tools.data?.find(({ name }) => name === action?.source);
  const always = useSave(async (id: string) => {
    if (!source || !action) return;
    await api.tools.setRule({ id: source.id, tool: action.tool, rule: "allow" });
    await api.approvals.approve({ id });
  });
  if (!action) return null;
  // A tool that changes things always asks, so this is not offered for it.
  const harmless = source?.tools.find(({ name }) => name === action.tool)?.changes === false;
  const busy = approve.isPending || decline.isPending || always.isPending;
  const problem = approve.error ?? decline.error ?? always.error;
  return (
    <section
      aria-label="Waiting for your approval"
      className="elevated mb-2 animate-msg-in rounded-2xl px-4 pt-3 pb-3.5 text-ink"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-start gap-2.5 rounded-lg text-start outline-none focus-visible:outline-2 focus-visible:outline-focus"
      >
        <ShieldCheck
          aria-hidden="true"
          className="mt-0.5 size-[18px] shrink-0 text-ink-secondary"
        />
        <span className="min-w-0 flex-1">
          <span className="block text-body-sm text-ink-secondary">
            {readable(action.source)}
            {waiting.length > 1 ? ` · 1 of ${waiting.length}` : ""} · Expires at{" "}
            <time dateTime={new Date(action.expiresAt).toISOString()} className="tabular-nums">
              {/* One from a scheduled task can wait until tomorrow. */}
              {new Date(action.expiresAt).getDate() !== new Date().getDate() &&
                `${new Date(action.expiresAt).toLocaleDateString(undefined, { weekday: "short" })} `}
              {clock(action.expiresAt)}
            </time>
          </span>
          <span className="block text-body-lg font-medium wrap-anywhere">
            {action.bot} wants to {readable(action.tool)}
          </span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`mt-1 size-4 shrink-0 text-ink-tertiary ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open ? (
        <Whole>
          <Input input={action.input} />
        </Whole>
      ) : null}
      {problem ? (
        <p role="alert" className="mt-2 text-body-sm text-danger">
          {errorText(problem, "Could not do that.")}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="outline"
          disabled={busy}
          className="text-danger"
          onClick={() => decline.mutate(action.id)}
        >
          Deny
        </Button>
        {harmless ? (
          <Button variant="outline" disabled={busy} onClick={() => always.mutate(action.id)}>
            Always allow
          </Button>
        ) : null}
        <Button disabled={busy} onClick={() => approve.mutate(action.id)}>
          Allow once
        </Button>
      </div>
    </section>
  );
}
