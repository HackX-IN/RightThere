// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.
import { COMPOSIO, composioActions, isComposio } from "@rightthere/server/app-catalog";
import { actionLine } from "@rightthere/server/plain-words";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  Clock,
  Eye,
  History,
  PencilLine,
  ShieldCheck,
  TriangleAlert,
  Zap,
} from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { api, errorText, type Message, useBots, useSave, useTools } from "../lib/api.ts";
import { providerName } from "../lib/providers.ts";
import { ruleText } from "../lib/rule.ts";
import { clock } from "../lib/time.ts";
import { composioWords } from "../notices/words.ts";
import { SourceLogo, sourceLabel } from "../settings/source-look.tsx";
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

export const readable = (tool: string) =>
  tool
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase();

/** What a tool does, after "wants to". Anything not listed here is named as its service names it. */
const DEEDS: Record<string, string> = {
  "apps windows": "see which programs are open",
  "apps read": "read a program's window",
  "apps open": "open a program",
  "apps click": "press something in a program",
  "apps fill": "type into a program",
  "apps point": "show you where something is",
  "screen use_window": "see and use a window",
  "screen point": "show you where something is",
  "screen screenshot": "look at the window",
  "screen zoom": "look closer at the window",
  "screen left_click": "click in the window",
  "screen right_click": "right-click in the window",
  "screen middle_click": "middle-click in the window",
  "screen double_click": "double-click in the window",
  "screen triple_click": "triple-click in the window",
  "screen left_click_drag": "drag in the window",
  "screen mouse_move": "move the mouse",
  "screen scroll": "scroll the window",
  "screen type": "type into the window",
  "screen key": "press a key in the window",
  "screen hold_key": "hold a key in the window",
  "screen wait": "wait for the window",
  "screen cursor_position": "see where the mouse is",
  "browser download": "save a file from the page",
  "browser upload": "add a saved file to the page",
  "schedules add": "add a schedule",
  "schedules remove": "remove a schedule",
  "schedules list": "look at its schedules",
  "meetings join": "join a meeting",
  "meetings list": "look at its meetings",
  "code run": "run code",
  "browser search": "search the web",
  "browser open": "open a page",
  "browser follow": "open a link",
  "browser read": "read the page",
  "browser click": "press something on the page",
  "browser fill": "fill in a field",
  "browser back": "go back a page",
  "browser forward": "go forward a page",
  "browser reload": "load the page again",
  "browser more": "read more of the page",
  "browser scroll": "scroll the page",
  "browser wait": "wait for the page",
  "browser hover": "point at something on the page",
  "browser expand": "open a part of the page",
  "browser tabs": "look at its tabs",
  "browser press": "press a key on the page",
  "composio COMPOSIO_SEARCH_TOOLS": "look for the right app action",
  "composio COMPOSIO_GET_TOOL_SCHEMAS": "look up how an app action works",
  "composio COMPOSIO_MANAGE_CONNECTIONS": "manage app connections",
  "composio COMPOSIO_MULTI_EXECUTE_TOOL": "use your connected apps",
  "composio COMPOSIO_REMOTE_WORKBENCH": "run code in Composio",
  "composio COMPOSIO_REMOTE_BASH_TOOL": "run a command in Composio",
  "gmail create_draft": "draft an email",
  "gmail send_message": "send an email",
  "gmail send_email": "send an email",
  "gmail reply": "answer an email",
  "gmail trash_thread": "move an email to the trash",
  "calendar create_event": "add an event to your calendar",
  "calendar update_event": "change an event in your calendar",
  "calendar delete_event": "delete an event from your calendar",
};
/** So many steps are named in one line. The details have them all. */
const MAX_STEPS_SHOWN = 4;
/** Names the program and the button, so that nobody has to open the details to know what is asked. */
function programWords(
  tool: string,
  { program, name, title, address, steps }: Record<string, unknown>,
): string | undefined {
  const shown = (value: unknown) =>
    typeof value === "string" && value.trim()
      ? `“${value.length > 60 ? `${value.slice(0, 60)}…` : value}”`
      : undefined;
  if (tool === "open" && shown(program)) {
    return shown(address)
      ? `open ${shown(address)} in ${shown(program)}`
      : `open ${shown(program)}`;
  }
  if (tool === "windows" && shown(program)) return `find the window of ${shown(program)}`;
  if (tool === "read" && shown(title)) return `read the window ${shown(title)}`;
  if (tool === "click" && shown(name) && shown(title))
    return `press ${shown(name)} in ${shown(title)}`;
  if (tool === "steps" && Array.isArray(steps) && shown(title)) {
    const all = steps.flatMap(({ name: part, text }) =>
      text === undefined
        ? [shown(part) ? `press ${shown(part)}` : "press a button"]
        : [`type into ${shown(part) ?? "a box"}`],
    );
    const rest = all.length - MAX_STEPS_SHOWN;
    const most = all.slice(0, MAX_STEPS_SHOWN).join(", ");
    return `${most}${rest > 0 ? ` and ${rest} more` : ""} in ${shown(title)}`;
  }
  if (tool === "fill" && shown(title)) return `type into ${shown(title)}`;
  return undefined;
}

export const deed = (source: string, tool: string, input: Record<string, unknown> = {}) =>
  (source === "apps" ? programWords(tool, input) : undefined) ??
  composioWords(tool, input) ??
  DEEDS[`${source} ${tool}`] ??
  readable(tool);

/** More than this are folded into one line, because a task in a program takes dozens. */
const MAX_SHOWN = 3;

function AutoSteps({ steps }: { steps: Message["steps"] }) {
  const rows = steps.map((step, index) => (
    <p
      // biome-ignore lint/suspicious/noArrayIndexKey: steps are only ever added at the end.
      key={index}
      className="mt-1.5 flex h-8 w-fit max-w-full items-center gap-2 rounded-full bg-ink/[0.035] px-3 text-body-sm text-ink-secondary shadow-[inset_0_0_0_0.5px_var(--hairline)]"
    >
      <Zap aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate">
        {deed(step.source, step.tool, step.input).replace(/^./, (letter) => letter.toUpperCase())}
      </span>
      <span className="shrink-0 text-ink-tertiary">
        {step.status === "done" ? "Done on Auto" : "Auto tried. It did not work"}
      </span>
    </p>
  ));
  if (steps.length <= MAX_SHOWN) return rows;
  const failed = steps.filter(({ status }) => status !== "done").length;
  return (
    <details className="group/auto mt-1.5 max-w-full text-body-sm text-ink-secondary">
      <summary className="flex h-8 w-fit cursor-pointer list-none items-center gap-2 rounded-full bg-ink/[0.035] px-3 shadow-[inset_0_0_0_0.5px_var(--hairline)]">
        <Zap aria-hidden="true" className="size-3.5 shrink-0" />
        {steps.length} steps done on Auto{failed > 0 ? `, ${failed} did not work` : ""}
        <ChevronDown aria-hidden="true" className="size-3.5 group-open/auto:rotate-180" />
      </summary>
      <div className="max-h-64 overflow-y-auto">{rows}</div>
    </details>
  );
}

const isMoment = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value);

/** In words where that loses nothing. The owner has to be able to read all that they allow. */
function Value({ name, value }: { name: string; value: unknown }): ReactNode {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (isMoment(value) && !Number.isNaN(Date.parse(value))) {
    const at = new Date(value);
    return (
      <span title={value}>{at.toLocaleString([], { dateStyle: "full", timeStyle: "short" })}</span>
    );
  }
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value === null || value === undefined) return "None";
  if (name === "rule") {
    const text = ruleText(value);
    if (text) return text;
  }
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item !== "object")) return value.join(", ");
    return value.map((item, index) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: what waits for approval never changes.
      <span key={index} className="mt-1 block border-s-2 border-hairline ps-2.5">
        <Value name="" value={item} />
      </span>
    ));
  }
  return Object.entries(value).map(([key, inner]) => (
    <span key={key} className="block">
      <span className="text-ink-tertiary">{readable(key)}: </span>
      <Value name={key} value={inner} />
    </span>
  ));
}

const LABELS: Record<string, string> = {
  ...{ rule: "When", task: "What it does", url: "Link" },
  ...{ target: "On", element: "It says", window: "Window", coordinate: "Place" },
};

/** Short enough to sit beside its name. */
const brief = (value: unknown) =>
  typeof value !== "object" && String(value).length <= 64 && !String(value).includes("\n");

/** What the owner is about to allow, whole and unshortened. */
export function Input({ input }: { input: Action["input"] }) {
  const entries = Object.entries(input);
  if (entries.length === 0) return <p className="text-ink-secondary">No further details.</p>;
  return (
    <dl className="divide-y divide-hairline">
      {entries.map(([name, value]) => (
        <div
          key={name}
          className={`py-2 first:pt-0.5 last:pb-0.5 ${brief(value) ? "flex flex-wrap items-baseline gap-x-3" : ""}`}
        >
          <dt
            className={`text-label text-ink-tertiary first-letter:uppercase ${brief(value) ? "w-20 shrink-0" : "mb-1"}`}
          >
            {LABELS[name] ?? readable(name)}
          </dt>
          <dd
            className={`min-w-0 whitespace-pre-wrap wrap-anywhere ${brief(value) ? "flex-1 basis-40" : ""} ${name === "code" ? "font-mono text-label" : ""}`}
          >
            <Value name={name} value={value} />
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
    <div className="mt-3 rounded-xl bg-ink/[0.04] text-body-sm shadow-[inset_0_0_0_0.5px_var(--hairline)]">
      <div
        ref={box}
        className={`overflow-y-auto px-3.5 py-2.5 ${tall ? "max-h-[50dvh]" : "max-h-52"} ${more ? "[mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)]" : ""}`}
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

/** For a program that stays open after the task. */
function CloseProgram({ id, name }: { id: string; name: string }) {
  const close = useSave(() => api.approvals.closeProgram({ id }));
  const closed = close.data?.closed;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-body-sm text-ink-secondary">
      <Button variant="outline" size="sm" disabled={close.isPending} onClick={() => close.mutate()}>
        Close {name}
      </Button>
      <span role="status">
        {close.error
          ? errorText(close.error, "Could not close it.")
          : closed === null
            ? "RightThere restarted since it opened this, so close it yourself."
            : closed === 0
              ? "It is not open any more."
              : closed
                ? "Asked it to close. If it wants to save first, answer it there."
                : null}
      </span>
    </div>
  );
}

/** An expired card stays dead. This asks the bot, which then makes a new one. */
function AskAgain({ threadId, what }: { threadId: string; what: string }) {
  const ask = useSave(() =>
    api.messages.send({
      threadId,
      text: `That request expired before I answered. Ask me again: ${what}.`,
    }),
  );
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-body-sm text-ink-secondary">
      <Button
        variant="outline"
        size="sm"
        disabled={ask.isPending || ask.isSuccess}
        onClick={() => ask.mutate()}
      >
        Ask again
      </Button>
      <span role="status">{ask.error ? errorText(ask.error, "Could not send it.") : null}</span>
    </div>
  );
}

/** What became of the actions in a message. The ones that wait are above the text box. */
export function Actions({ message }: { message: Message }) {
  const settled = message.actions.flatMap((action) =>
    action.status === "waiting" ? [] : [{ ...action, state: STATES[action.status] }],
  );
  const stale =
    settled.length === message.actions.length &&
    settled.some(({ status }) => status !== "running") &&
    /\b(waiting|approv\w*|i(?:'ve| have) asked)\b/i.test(message.text.replaceAll("’", "'"));
  const rows = settled.map(({ id, source, tool, input, state }) => (
    <details key={id} className="group/action mt-1.5 max-w-[35rem] text-body-sm">
      <summary className="flex h-8 w-fit max-w-full cursor-pointer list-none items-center gap-2 rounded-full bg-ink/[0.035] px-3 text-ink-secondary shadow-[inset_0_0_0_0.5px_var(--hairline)] outline-none hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus">
        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${state.dot}`} />
        <span className="truncate">
          {deed(source, tool, input).replace(/^./, (letter) => letter.toUpperCase())}
        </span>
        <span className="shrink-0 text-ink-tertiary">{state.text}</span>
        <ChevronDown
          aria-hidden="true"
          className="size-3.5 shrink-0 group-open/action:rotate-180"
        />
      </summary>
      <div className="mt-1 rounded-xl bg-ink/[0.045] px-3 py-2 text-body-sm">
        <Input input={input} />
      </div>
    </details>
  ));
  const opened = settled.filter(
    ({ source, tool, status }) => source === "apps" && tool === "open" && status === "done",
  );
  return (
    <>
      {stale ? (
        <p className="mt-1 text-label text-ink-tertiary">
          You have answered since this was written.
        </p>
      ) : null}
      <AutoSteps steps={message.steps.filter((step) => step.auto)} />
      {rows}
      {settled
        .filter(({ status }) => status === "expired")
        .map(({ id, source, tool, input }) => (
          <AskAgain key={id} threadId={message.threadId} what={deed(source, tool, input)} />
        ))}
      {opened.map(({ id, input }) => (
        <CloseProgram key={id} id={id} name={String(input.program)} />
      ))}
    </>
  );
}

/** Opens the activity log at what one bot did. */
export const SeeActivity = createContext<(bot: string) => void>(() => {});

/** Everything that waits for the owner in this chat, the oldest first. */
export function useWaiting(threadId: string) {
  const { data } = useQuery({
    queryKey: ["messages", threadId],
    queryFn: () => api.messages.list({ threadId }),
  });
  // How many actions each bot has asked for since the owner last wrote, so a stall is easy to see.
  const steps = new Map<string, number>();
  return (data?.messages ?? []).flatMap((message) => {
    if (message.author === "owner") steps.clear();
    return message.actions.flatMap((action) => {
      const step = (steps.get(message.authorName) ?? 0) + 1;
      steps.set(message.authorName, step);
      return action.status === "waiting"
        ? [{ ...action, bot: message.authorName, botId: message.botId, step }]
        : [];
    });
  });
}

/** Words in a tool's name after which nothing can be called back. */
const LASTING =
  /\b(delete|remove|trash|send|forward|reply|pay|purchase|buy|publish|post|share|merge)/i;
/**
 * Names that only look, read the same way as the server reads them: the verb comes first, after the
 * app's own name. A tool can act without saying that it changes things, so nothing else counts.
 */
function looks(source: string, tool: string): boolean {
  let name = tool.toLowerCase().replaceAll("-", "_");
  const app = `${source.toLowerCase().replaceAll("-", "_")}_`;
  while (name.startsWith(app)) name = name.slice(app.length);
  return /^(search|read|get|list|find|fetch|query|view|look|lookup|follow|back|forward|reload|more|scroll|wait|hover|tabs|windows|run)(_|$)/.test(
    name,
  );
}

const RISKS = {
  look: "Only looks. What it reads goes to the bot's model.",
  act: "This does something. Check the details first.",
  change: "Changes something. Check the details first.",
  lasting: "This may not be something you can take back.",
};
/** Said instead of the line above: these reach further than one app's own tool does. */
const PROGRAM =
  "“Allow for this task” lets it go on in this program until you write again. Sending, deleting and buying still ask you.";
const STEP = "Works in a program on your computer, as you. This step asks on its own.";
const WINDOW =
  "It uses your mouse and keyboard in this window only, for up to 60 steps or 15 minutes. Touch either to pause it.";
const SCHEDULE = "Schedules run only while RightThere is open.";

/** "in 25 minutes", or the day and time for one that waits longer. */
function until(moment: number): string {
  const minutes = Math.max(1, Math.round((moment - Date.now()) / 60_000));
  if (minutes <= 60) return `in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const later = new Date(moment);
  const day =
    later.getDate() === new Date().getDate()
      ? ""
      : `${later.toLocaleDateString(undefined, { weekday: "short" })} `;
  return `${day}${clock(moment)}`;
}

/** An answer after this long may be to something that is no longer true. */
const OLD_MS = 10 * 60_000;

/** "12 minutes ago". Undefined for one that has only just been asked. */
export function askedAgo(moment: number, now = Date.now()): string | undefined {
  const minutes = Math.floor((now - moment) / 60_000);
  if (minutes < 1) return undefined;
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
}

export function riskOf(source: string, tool: string, harmless: boolean): keyof typeof RISKS {
  // "notion-delete-page" and "bulkDelete" say it too.
  const words = readable(tool.replace(/([a-z])([A-Z])/g, "$1 $2"));
  if (LASTING.test(words)) return "lasting";
  if (!harmless) return "change";
  return looks(source, tool) ? "look" : "act";
}

/** Set by an answer, so that the next card takes the focus that would otherwise be lost. */
let answered = false;

/** A card that appears under the pointer must not be allowed by a click meant for something else. */
function useSettled(id: string | undefined): boolean {
  const [settled, setSettled] = useState<string>();
  useEffect(() => {
    if (!id) return;
    const timer = setTimeout(() => setSettled(id), 600);
    return () => clearTimeout(timer);
  }, [id]);
  return settled === id;
}

export function ApprovalBar({ waiting }: { waiting: ReturnType<typeof useWaiting> }) {
  const [action] = waiting;
  const [open, setOpen] = useState(true);
  const settled = useSettled(action?.id);
  const seeActivity = useContext(SeeActivity);
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    // The card is new for every action. Only one that follows an answer takes the focus.
    if (!answered || !action?.id) return;
    answered = false;
    card.current?.focus();
  }, [action?.id]);
  const tools = useTools();
  const bots = useBots();
  const approve = useSave((id: string) => api.approvals.approve({ id }));
  const forTask = useSave((id: string) => api.approvals.approve({ id, forTask: true }));
  const decline = useSave((id: string) => api.approvals.decline({ id }));
  const words = useQuery({
    queryKey: ["explain", action?.id],
    queryFn: () => api.approvals.explain({ id: action?.id ?? "" }),
    enabled: !!action,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const source = tools.data?.find(({ name }) => name === action?.source);
  const always = useSave(async (id: string) => {
    if (!source || !action) return;
    await api.tools.setRule({ id: source.id, tool: action.tool, rule: "allow" });
    await api.approvals.approve({ id });
  });
  const often = useQuery({
    queryKey: ["offers-always", action?.id],
    queryFn: () => api.approvals.offersAlways({ id: action?.id ?? "" }),
    enabled: !!action,
  });
  const forBot = useSave(async (id: string) => {
    await api.approvals.allowForBot({ id });
    await api.approvals.approve({ id });
  });
  if (!action) return null;
  // A tool that changes things always asks, so this is not offered for it.
  const harmless = source?.tools.find(({ name }) => name === action.tool)?.changes === false;
  const inside = composioActions(action.tool, action.input);
  const risk = inside
    ? inside.every(({ reads }) => reads)
      ? "look"
      : riskOf(action.source, inside.map(({ name }) => name).join(" "), false)
    : riskOf(action.source, `${action.tool} ${action.input.target ?? ""}`, harmless);
  const program = action.source === "apps" || action.source === "screen";
  const apps = action.forProgram;
  const window = action.source === "screen" && action.tool === "use_window";
  const engine = bots.data?.find(({ id }) => id === action.botId)?.engine;
  const code = !!source && isComposio(source) && COMPOSIO.code.test(action.tool);
  const RiskIcon =
    program || risk === "lasting" ? TriangleAlert : risk === "look" ? Eye : PencilLine;
  const ago = askedAgo(action.askedAt);
  // Our own tools look at the window or the page again before they act.
  const isOld = Date.now() - action.askedAt > OLD_MS && source?.kind !== "builtin";
  const busy =
    approve.isPending ||
    forTask.isPending ||
    decline.isPending ||
    always.isPending ||
    forBot.isPending;
  const problem = approve.error ?? forTask.error ?? decline.error ?? always.error ?? forBot.error;
  return (
    <section
      aria-label="Waiting for your approval"
      ref={card}
      tabIndex={-1}
      // Only with the keyboard on the card: a stray Esc elsewhere must not answer it.
      onKeyDown={(event) => {
        if (event.key !== "Escape" || busy) return;
        // Focus is still on this button while Settings opens, and that Esc is meant for Settings.
        if ((event.target as Element).closest("[data-activity]")) return;
        event.stopPropagation();
        answered = true;
        decline.mutate(action.id);
      }}
      onClickCapture={(event) => {
        answered = (event.target as Element).closest("[data-answer]") !== null;
      }}
      className="elevated mb-2 animate-msg-in rounded-2xl p-3.5 text-ink outline-none focus-visible:outline-2 focus-visible:outline-focus"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3 rounded-lg text-start outline-none focus-visible:outline-2 focus-visible:outline-focus"
      >
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink/[0.06] text-ink-secondary"
        >
          {source ? <SourceLogo source={source} /> : <ShieldCheck className="size-[18px]" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-body-lg leading-snug font-semibold wrap-anywhere">
            {window
              ? `Let ${action.bot} use “${action.input.title}” for this task?`
              : `${action.bot} wants to ${deed(action.source, action.tool, action.input)}`}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-label text-ink-tertiary">
            <span>{source ? sourceLabel(source) : readable(action.source)}</span>
            {action.step > 1 ? <span>Step {action.step} of this task</span> : null}
            {waiting.length > 1 ? <span>1 of {waiting.length}</span> : null}
            {ago ? (
              <span>
                Asked <time dateTime={new Date(action.askedAt).toISOString()}>{ago}</time>
              </span>
            ) : null}
            <span className="flex items-center gap-1">
              <Clock aria-hidden="true" className="size-3" />
              <span>
                Expires{" "}
                <time dateTime={new Date(action.expiresAt).toISOString()} className="tabular-nums">
                  {until(action.expiresAt)}
                </time>
              </span>
            </span>
          </span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 shrink-0 text-ink-tertiary transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
        />
      </button>
      {words.data?.text ? (
        <p className="mt-3 px-1 text-body-sm wrap-anywhere">
          <span className="text-ink-tertiary">In the bot's words: </span>
          {words.data.text}
        </p>
      ) : null}
      {open ? (
        <Whole>
          {program || Object.keys(action.input).length === 0 ? null : (
            <p dir="auto" className="mb-2 font-medium wrap-anywhere">
              {actionLine(action.source, action.tool, action.input)}
            </p>
          )}
          <Input
            input={
              window ? { reason: action.input.reason, program: action.input.program } : action.input
            }
          />
        </Whole>
      ) : null}
      <div
        className={`mt-2 flex items-start gap-2 rounded-xl px-3 py-2 text-body-sm ${risk === "lasting" ? "bg-danger/10 text-danger" : program ? "bg-warning/10 text-warning" : "bg-ink/[0.04] text-ink-secondary"}`}
      >
        <RiskIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        <div>
          <p>{window ? WINDOW : apps ? PROGRAM : program ? STEP : RISKS[risk]}</p>
          {isOld && risk !== "look" ? (
            <p>
              {action.checked
                ? "If what this is about changed since the bot asked, nothing is done and the bot looks again."
                : "This has waited a while, and RightThere cannot tell whether anything changed since."}
            </p>
          ) : null}
          {window ? (
            <p className="text-ink-secondary">
              Pictures of this window go to the model behind{" "}
              {engine ? providerName(engine) : "this bot"} and are never saved. Sending, deleting
              and buying still ask you, and so does whatever has no readable name.
            </p>
          ) : null}
          {code ? (
            <p className="text-ink-secondary">
              Code can send or delete in your connected apps. Allowing it for this task runs more
              without asking, until you write again.
            </p>
          ) : null}
          {action.source === "schedules" && action.tool === "add" ? (
            <p className="text-ink-secondary">{SCHEDULE}</p>
          ) : null}
        </div>
      </div>
      {often.data ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-body-sm">
          <p>You allowed this three times. Stop asking {action.bot} for it?</p>
          <Button
            data-answer
            variant="link"
            className="h-auto rounded-sm p-0 text-body-sm"
            disabled={busy || !settled}
            title="You can take it back under Settings, What they learned."
            onClick={() => forBot.mutate(action.id)}
          >
            Allow this for {action.bot}
          </Button>
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="mt-2 text-body-sm text-danger">
          {errorText(problem, "Could not do that.")}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Button
          data-activity
          variant="ghost"
          size="sm"
          className="-ms-1 text-ink-secondary"
          onClick={() => seeActivity(action.bot)}
        >
          <History aria-hidden="true" />
          Past activity
        </Button>
        <div className="ms-auto flex flex-wrap items-center justify-end gap-2">
          <Button
            data-answer
            variant="outline"
            disabled={busy}
            className="text-danger"
            aria-keyshortcuts="Escape"
            title="Deny (Esc while on this card)"
            onClick={() => decline.mutate(action.id)}
          >
            Deny
          </Button>
          {harmless && action.source !== "apps" ? (
            <Button
              data-answer
              variant="outline"
              disabled={busy || !settled}
              onClick={() => always.mutate(action.id)}
            >
              Always allow
            </Button>
          ) : null}
          {code ? (
            <Button
              data-answer
              variant="outline"
              disabled={busy || !settled}
              title="Runs further code in this task without asking, until you write again. Code can also send or delete."
              onClick={() => forTask.mutate(action.id)}
            >
              Allow code for this task
            </Button>
          ) : null}
          {risk === "look" && !inside && !program ? (
            <Button
              data-answer
              variant="outline"
              disabled={busy || !settled}
              onClick={() => forTask.mutate(action.id)}
            >
              Allow for this task
            </Button>
          ) : null}
          <Button
            data-answer
            variant={window || apps ? "outline" : "default"}
            disabled={busy || !settled}
            onClick={() => approve.mutate(action.id)}
          >
            <Check aria-hidden="true" />
            {window ? "Ask for every action" : "Allow once"}
          </Button>
          {window || apps ? (
            <Button
              data-answer
              disabled={busy || !settled}
              onClick={() => forTask.mutate(action.id)}
            >
              <Check aria-hidden="true" />
              Allow for this task
            </Button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
