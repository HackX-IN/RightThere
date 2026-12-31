// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import {
  Check,
  Copy,
  LoaderCircle,
  Pencil,
  RefreshCw,
  RotateCcw,
  Square,
  Volume2,
} from "lucide-react";
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { BotCard } from "../bots/bot-card.tsx";
import {
  type Artifact,
  api,
  type Bot,
  errorText,
  type Message,
  useSave,
  useVoice,
} from "../lib/api.ts";
import { dropDraft, useDraft } from "../lib/live.ts";
import { play } from "../lib/sound.ts";
import { clock } from "../lib/time.ts";
import { cn } from "../lib/utils.ts";
import { Button } from "../ui/button.tsx";
import { IconTooltip } from "../ui/icon-tooltip.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { Actions } from "./actions.tsx";
import { ArtifactCard } from "./artifact.tsx";
import { Learned } from "./learned.tsx";
import { Markdown } from "./markdown.tsx";
import { MeetingAsk } from "./meeting-ask.tsx";
import { OwnText } from "./own-text.tsx";
import { Progress } from "./progress.tsx";
import { Remembered } from "./remembered.tsx";
import { isWide, settle } from "./rich.ts";
import { SentFiles } from "./sent-files.tsx";
import { useCopy } from "./use-copy.ts";

/** More than this, and a bubble is a wall of grey. */
const LONG = 420;

/** How the owner's message came in. */
const VIA = {
  schedule: "Schedule",
  trigger: "Trigger",
  telegram: "Telegram",
  call: "Call",
  meeting: "Meeting",
  voice: "Spoken",
};

interface Props {
  message: Message;
  /** Missing for the owner and for a deleted bot. */
  bot: Bot | undefined;
  named: boolean;
  /** Where it stands among messages in a row from the same speaker. */
  first: boolean;
  last: boolean;
  artifacts?: Artifact[] | undefined;
  latest: boolean;
  /** The owner's last message, which they may still change. */
  editable: boolean;
  onOpenModels: () => void;
  onOpenMemory: () => void;
  /** Shows a skill that a bot suggests. */
  onReviewSkill: (draftId: string) => void;
}

/** Drawn again only when something of its own changed, not with every word of another reply. */
export const MessageView = memo(function MessageView({
  message,
  bot,
  named,
  first,
  last,
  artifacts = [],
  latest,
  editable,
  onOpenModels,
  onOpenMemory,
  onReviewSkill,
}: Props) {
  const own = message.author === "owner";
  const working = message.status === "queued" || message.status === "running";
  const draft = useDraft(message.id);
  useEffect(() => {
    if (!working) dropDraft(message.id);
  }, [working, message.id]);
  const waiting = message.actions.some(({ status }) => status === "waiting");
  const [editing, setEditing] = useState(false);
  const again = useSave(() => api.messages.retry({ id: message.id }));
  const written = message.text || (working ? draft : "");
  const text = useMemo(
    () => (working && !own ? settle(written) : written),
    [working, own, written],
  );
  const wide = useMemo(() => isWide(text), [text]);
  const look = readLook(bot ?? { avatar: "", id: message.authorName, name: message.authorName });
  const structured = !own && /^(#{1,6} |[-*] |\d+[.)] |> |\||\s*[`~]{3})/m.test(text);
  // Headings, lists, tables and code need room: such a reply stands on the page, without a bubble.
  const free = structured || (!own && text.length > LONG);
  const time = (
    <time
      dateTime={new Date(message.createdAt).toISOString()}
      className="text-label text-ink-tertiary tabular-nums"
    >
      {own && message.via !== "app" ? `${VIA[message.via]} · ` : ""}
      {clock(message.createdAt)}
    </time>
  );
  return (
    <div
      className={cn(
        "group/message relative flex animate-msg-in flex-col hover:z-[1]",
        own ? "items-end" : "items-start",
        first ? "mt-5" : "mt-1",
      )}
    >
      {named ? (
        <div dir="auto" className="mb-1.5 flex items-center gap-2 text-body-sm font-medium">
          <BotCard botId={message.botId}>
            <BotAvatar look={look} size={22} mood={working && !text ? "thinking" : "idle"} />
            {message.authorName}
          </BotCard>
        </div>
      ) : null}
      {message.files.length > 0 ? <SentFiles files={message.files} spaced={text !== ""} /> : null}
      {editing ? (
        <EditMessage message={message} onDone={() => setEditing(false)} />
      ) : text ? (
        <div
          className={cn(
            "relative w-fit max-[40rem]:max-w-[calc(100%-12px)]",
            free
              ? "w-full max-w-full max-[40rem]:max-w-full"
              : wide
                ? "max-w-[calc(100%-41px)]"
                : "max-w-[min(35rem,80%,calc(100%-82px))]",
          )}
        >
          <div
            dir="auto"
            className={cn(
              "max-w-full min-w-9 text-body-lg",
              free ? "free-reply px-1 text-ink" : "rounded-[18px] px-3.5 py-2.5",
              own && "user-bubble whitespace-pre-wrap wrap-anywhere",
              !own && !free && "bg-bubble text-ink",
              own
                ? [!first && "rounded-se-md", !last && "rounded-ee-md"]
                : !free && [!first && "rounded-ss-md", !last && "rounded-es-md"],
            )}
          >
            {message.via === "meeting" && own ? (
              <MeetingAsk text={text} />
            ) : own ? (
              <OwnText text={text} />
            ) : (
              <Markdown text={text} live={working} />
            )}
          </div>
          {/* Inside a run of messages there is no row below, so copy waits at the side. */}
          {working || free || last ? null : <CopyButton message={message} />}
          {working || free || last || own ? null : <SpeakButton message={message} />}
        </div>
      ) : null}
      {own && message.event ? (
        <details className="mt-1 max-w-[min(35rem,80%)] text-body-sm text-ink-secondary">
          <summary className="cursor-pointer text-end">What arrived</summary>
          <pre
            dir="auto"
            className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-ink/[0.06] px-3 py-2 text-start font-sans wrap-anywhere"
          >
            {message.event}
          </pre>
        </details>
      ) : null}
      {working && !waiting ? (
        <Progress message={message} look={look} named={named} written={text !== ""} />
      ) : null}
      <Actions message={message} />
      {message.status === "done" && message.error && TAKEN[message.error] ? (
        <p className="mt-1.5 text-label text-ink-tertiary">{TAKEN[message.error]}.</p>
      ) : null}
      {artifacts.length > 0 ? (
        <div className={cn("flex max-w-full flex-wrap items-start gap-2", text && "mt-2")}>
          {artifacts.map((artifact) => (
            <ArtifactCard key={artifact.id} artifact={artifact} />
          ))}
        </div>
      ) : null}
      <Remembered memories={message.memories} onOpenMemory={onOpenMemory} />
      {latest ? <Learned message={message} onReview={onReviewSkill} /> : null}
      {message.status === "failed" ? (
        <Failure message={message} canRetry={latest} onOpenModels={onOpenModels} />
      ) : null}
      {working || (!last && message.status !== "stopped") ? null : (
        <div className="mt-1 flex min-h-7 items-center gap-0.5 px-1 text-label text-ink-tertiary">
          {own ? null : <span className="me-1.5">{time}</span>}
          {message.status === "stopped" ? (
            <span className="me-1.5">{TAKEN[message.error ?? ""] ?? "Stopped"}</span>
          ) : null}
          {/* The same order everywhere: copy, then what changes the message. They stay in sight on
              the newest reply and on touch screens, and appear under the pointer elsewhere. */}
          <span
            className={cn(
              "flex items-center gap-0.5 group-focus-within/message:opacity-100 group-hover/message:opacity-100 [@media(hover:none)]:opacity-100",
              !(latest && !own) && "opacity-0",
            )}
          >
            {message.text && !editing ? <CopyButton message={message} inline /> : null}
            {message.text && !own ? <SpeakButton message={message} inline /> : null}
            {latest && !own && message.status === "done" ? (
              <RowButton
                label="Regenerate"
                disabled={again.isPending}
                onClick={() => again.mutate(undefined)}
              >
                <RefreshCw size={15} strokeWidth={1.8} />
              </RowButton>
            ) : null}
            {own &&
            editable &&
            !editing &&
            !message.files.some(({ type }) => type === "audio/wav") ? (
              <RowButton label="Edit" onClick={() => setEditing(true)}>
                <Pencil size={15} strokeWidth={1.8} />
              </RowButton>
            ) : null}
          </span>
          {own ? <span className="ms-1.5">{time}</span> : null}
          {again.isError ? (
            <span role="alert" className="text-danger">
              {errorText(again.error, "It could not be written again.")}
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}, same);

/** The callbacks are new every time and always do the same. */
function same(before: Props, after: Props): boolean {
  const keys = Object.keys({ ...before, ...after }) as (keyof Props)[];
  return keys.every(
    (key) =>
      key === "onOpenModels" ||
      key === "onOpenMemory" ||
      key === "onReviewSkill" ||
      Object.is(before[key], after[key]) ||
      (key === "artifacts" && sameItems(before.artifacts, after.artifacts)),
  );
}

const sameItems = (before: Artifact[] = [], after: Artifact[] = []) =>
  before.length === after.length && before.every((item, index) => item === after[index]);

/** Why a bot that used the mouse and the keyboard had to end its task. */
const TAKEN: Record<string, string> = {
  stopped_owner: "You stopped this task",
  stopped_lost: "Stopped, because RightThere could not notice you taking over",
  stopped_late: "Stopped, because it stayed paused for five minutes",
};

/** What the server records for a failure that has a known cause. */
const REASONS: Record<string, string> = {
  not_installed: "The app behind this bot is not installed on this computer.",
  signed_out:
    "This bot's model is signed out or its key does not work. Fix it in Models, then try once more.",
  usage_limit: "The allowance for this model is used up for now. Try again later.",
  plan_refused: "Your plan does not cover this use. Nothing was charged.",
  timeout: "This took too long, so it was stopped.",
};

const failureText = ({ error, authorName }: Message) =>
  !error || error === "failed"
    ? `${authorName} could not reply. Something went wrong.`
    : (REASONS[error] ?? error);

function Failure({
  message,
  canRetry,
  onOpenModels,
}: {
  message: Message;
  canRetry: boolean;
  onOpenModels: () => void;
}) {
  const retry = useSave(() => api.messages.retry({ id: message.id }));
  return (
    <div
      role="alert"
      className="elevated mt-1.5 max-w-[35rem] rounded-xl px-4 py-3 text-body-sm text-ink"
    >
      <p>{failureText(message)}</p>
      <div className="mt-2 flex gap-2">
        {canRetry ? (
          <Button
            variant="outline"
            size="sm"
            disabled={retry.isPending}
            onClick={() => retry.mutate(undefined)}
          >
            <RotateCcw />
            Try again
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" onClick={onOpenModels}>
          Check models
        </Button>
      </div>
    </div>
  );
}

function RowButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <IconTooltip label={label}>
      <IconTooltip label={label}>
        <button
          type="button"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          className="press -my-1 grid size-7 place-items-center rounded-full text-ink-tertiary outline-none hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50"
        >
          {children}
        </button>
      </IconTooltip>
    </IconTooltip>
  );
}

/** Sending replaces the message and what answered it. */
function EditMessage({ message, onDone }: { message: Message; onDone: () => void }) {
  const [text, setText] = useState(message.text);
  const save = useSave(() => api.messages.edit({ id: message.id, text: text.trim() }), onDone);
  const send = () => text.trim() && !save.isPending && save.mutate(undefined);
  return (
    <div className="w-full max-w-[35rem] rounded-[18px] bg-ink/[0.06] p-2">
      <Textarea
        autoFocus
        aria-label="Your message"
        maxLength={32_000}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onDone();
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            send();
          }
        }}
        // The caret shows where the focus is, so the box needs no ring of its own.
        className="max-h-60 min-h-16 resize-none border-0 bg-transparent text-body-lg shadow-none focus-visible:ring-0"
      />
      <div className="mt-1 flex items-center justify-end gap-1.5">
        {save.isError ? (
          <p role="alert" className="me-auto px-2 text-body-sm text-danger">
            {errorText(save.error, "It was not sent.")}
          </p>
        ) : null}
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="button" size="sm" disabled={!text.trim() || save.isPending} onClick={send}>
          Send
        </Button>
      </div>
    </div>
  );
}

/** Reads a bot's message aloud. A second press stops it. */
function SpeakButton({ message, inline = false }: { message: Message; inline?: boolean }) {
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const [problem, setProblem] = useState<string | null>(null);
  /** Ends the reading that is going on. A new one gets its own. */
  const reading = useRef<AbortController | null>(null);
  const stop = useCallback(() => {
    reading.current?.abort();
    reading.current = null;
    setState("idle");
  }, []);
  useEffect(() => stop, [stop]);
  const speaking = useVoice().data?.speaking;
  const press = async () => {
    if (state !== "idle") return stop();
    setProblem(null);
    setState("loading");
    const mine = new AbortController();
    reading.current = mine;
    const ask = (piece: number) =>
      api.voice.read({ messageId: message.id, piece }, { signal: mine.signal });
    try {
      let next = ask(0);
      for (let piece = 0; ; piece++) {
        const { sound, pieces } = await next;
        // The piece after this one is made while this one is heard.
        if (piece + 1 < pieces) {
          next = ask(piece + 1);
          next.catch(() => undefined);
        }
        if (mine.signal.aborted) return;
        setState("playing");
        await play(sound, mine.signal);
        if (mine.signal.aborted || piece + 1 >= pieces) break;
      }
      setState("idle");
    } catch (error) {
      if (mine.signal.aborted) return;
      // Without the voice on this computer the button fetches it, so nobody has to look for it.
      if (speaking && !speaking.ready && !speaking.loading) {
        await api.voice.download({ model: "speaking" }).catch(() => undefined);
        setProblem("Downloading the voice. Press again when it is ready.");
      } else setProblem(errorText(error, "It could not be read aloud."));
      setState("idle");
    }
  };
  const label = problem ?? (state === "idle" ? "Read aloud" : "Stop reading");
  return (
    <IconTooltip label={label}>
      <button
        type="button"
        aria-label={state === "idle" ? "Read aloud" : "Stop reading"}
        onClick={() => void press()}
        className={cn(
          "grid size-7 place-items-center rounded-full text-ink-tertiary outline-none hover:bg-ink/[0.06] hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus",
          inline ? "-my-1" : "absolute start-full top-1/2 z-10 ms-9 -translate-y-1/2",
          inline || state !== "idle" || problem ? "" : "opacity-0 group-hover/message:opacity-100",
        )}
      >
        {state === "loading" ? (
          <LoaderCircle size={15} strokeWidth={1.8} className="animate-spin" />
        ) : state === "playing" ? (
          <Square size={13} strokeWidth={1.8} />
        ) : (
          <Volume2 size={15} strokeWidth={1.8} />
        )}
      </button>
    </IconTooltip>
  );
}

function CopyButton({ message, inline = false }: { message: Message; inline?: boolean }) {
  const own = message.author === "owner";
  const [copied, copy] = useCopy();
  return (
    <IconTooltip label={copied ? "Copied" : "Copy"}>
      <button
        type="button"
        aria-label={copied ? "Copied" : "Copy message"}
        onClick={() => copy(message.text)}
        className={cn(
          "grid size-7 place-items-center rounded-full text-ink-tertiary outline-none hover:bg-ink/[0.06] hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus [@media(hover:none)]:hidden",
          inline
            ? "-my-1"
            : [
                "absolute top-1/2 z-10 -translate-y-1/2",
                own ? "end-full me-1.5" : "start-full ms-1.5",
              ],
          copied || inline ? "" : "opacity-0 group-hover/message:opacity-100",
        )}
      >
        {copied ? <Check size={15} strokeWidth={1.8} /> : <Copy size={15} strokeWidth={1.8} />}
      </button>
    </IconTooltip>
  );
}
