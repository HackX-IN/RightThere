// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { Check, ChevronDown, Copy, FileText, RotateCcw } from "lucide-react";
import { useEffect } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { type Artifact, api, type Bot, type Message, useSave } from "../lib/api.ts";
import { dropDraft, useDraft } from "../lib/live.ts";
import { clock } from "../lib/time.ts";
import { cn } from "../lib/utils.ts";
import { Button } from "../ui/button.tsx";
import { IconTooltip } from "../ui/icon-tooltip.tsx";
import { Actions } from "./actions.tsx";
import { ArtifactCard } from "./artifact.tsx";
import { ownParts } from "./file-blocks.ts";
import { Markdown } from "./markdown.tsx";
import { Remembered } from "./remembered.tsx";
import { SentFiles } from "./sent-files.tsx";
import { useCopy } from "./use-copy.ts";

/** How the owner's message came in. */
const VIA = {
  schedule: "Schedule",
  telegram: "Telegram",
  call: "Call",
  meeting: "Meeting",
};

export function MessageView({
  message,
  bot,
  named,
  first,
  last,
  artifacts = [],
  latest,
  onOpenModels,
  onOpenMemory,
}: {
  message: Message;
  /** Missing for the owner and for a deleted bot. */
  bot: Bot | undefined;
  named: boolean;
  /** Where it stands among messages in a row from the same speaker. */
  first: boolean;
  last: boolean;
  artifacts?: Artifact[] | undefined;
  latest: boolean;
  onOpenModels: () => void;
  onOpenMemory: () => void;
}) {
  const own = message.author === "owner";
  const working = message.status === "queued" || message.status === "running";
  const draft = useDraft(message.id);
  useEffect(() => {
    if (!working) dropDraft(message.id);
  }, [working, message.id]);
  const waiting = message.actions.some(({ status }) => status === "waiting");
  const text = message.text || (working ? draft : "");
  const look = readLook(bot?.avatar ?? "", bot?.id ?? message.authorName);
  const structured = !own && /^(#{1,6} |[-*] |\d+[.)] |> |```|\|)/m.test(text);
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
          <BotAvatar look={look} size={22} mood={working && !text ? "thinking" : "idle"} />
          {message.authorName}
        </div>
      ) : null}
      {message.files.length > 0 ? <SentFiles files={message.files} spaced={text !== ""} /> : null}
      {text ? (
        <div className="relative w-fit max-w-[min(35rem,80%,calc(100%-82px))] max-[40rem]:max-w-[calc(100%-12px)]">
          <div
            dir="auto"
            className={cn(
              "max-w-full min-w-9 rounded-[18px] px-3.5 py-2.5 text-body-lg",
              own ? "user-bubble whitespace-pre-wrap wrap-anywhere" : "bg-bubble text-ink",
              structured && "px-4 py-3",
              own
                ? [!first && "rounded-se-md", !last && "rounded-ee-md"]
                : [!first && "rounded-ss-md", !last && "rounded-es-md"],
            )}
          >
            {message.via === "meeting" && own ? (
              <details>
                <summary className="cursor-pointer rounded-md font-medium outline-none focus-visible:ring-2 focus-visible:ring-current">
                  What was said in the meeting
                </summary>
                <div className="mt-2 text-body-sm">{text}</div>
              </details>
            ) : own ? (
              <OwnText text={text} />
            ) : (
              <Markdown text={text} />
            )}
          </div>
          {working ? null : <CopyButton message={message} />}
        </div>
      ) : null}
      {working && !text && !waiting ? (
        <div role="status" className="flex items-center gap-2.5 py-1">
          {named ? null : <BotAvatar look={look} size={32} mood="thinking" />}
          <span className="text-body text-ink-secondary">
            {named ? "Thinking…" : `${message.authorName} is thinking…`}
          </span>
        </div>
      ) : null}
      <Actions message={message} />
      {artifacts.length > 0 ? (
        <div className={cn("flex max-w-full flex-col items-start gap-2", text && "mt-2")}>
          {artifacts.map((artifact) => (
            <ArtifactCard key={artifact.id} artifact={artifact} />
          ))}
        </div>
      ) : null}
      <Remembered memories={message.memories} onOpenMemory={onOpenMemory} />
      {message.status === "failed" ? (
        <Failure message={message} canRetry={latest} onOpenModels={onOpenModels} />
      ) : null}
      {working || (!last && message.status !== "stopped") ? null : (
        <p className="mt-1 px-1 text-label text-ink-tertiary">
          {time}
          {message.status === "stopped" ? " · Stopped" : null}
        </p>
      )}
    </div>
  );
}

function OwnText({ text }: { text: string }) {
  return ownParts(text).map((part, index) =>
    "text" in part ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a sent message never change.
      <span key={index} className="block">
        {part.text}
      </span>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a sent message never change.
      <details key={index} className="group/file my-1 rounded-xl bg-app/50 text-body-sm">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-2.5 py-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-current">
          <FileText size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">{part.file}</span>
          <ChevronDown
            size={14}
            aria-hidden="true"
            className="shrink-0 transition-transform group-open/file:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <pre className="max-h-60 overflow-auto px-2.5 pb-2.5 font-mono text-label whitespace-pre-wrap">
          {part.content}
        </pre>
      </details>
    ),
  );
}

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

function CopyButton({ message }: { message: Message }) {
  const own = message.author === "owner";
  const [copied, copy] = useCopy();
  return (
    <IconTooltip label={copied ? "Copied" : "Copy"}>
      <button
        type="button"
        aria-label={copied ? "Copied" : "Copy message"}
        onClick={() => copy(message.text)}
        className={cn(
          "absolute top-1/2 z-10 grid size-7 -translate-y-1/2 place-items-center rounded-full text-ink-tertiary outline-none hover:bg-ink/[0.06] hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus [@media(hover:none)]:hidden",
          own ? "end-full me-1.5" : "start-full ms-1.5",
          copied ? "" : "opacity-0 group-hover/message:opacity-100",
        )}
      >
        {copied ? <Check size={15} strokeWidth={1.9} /> : <Copy size={15} strokeWidth={1.9} />}
      </button>
    </IconTooltip>
  );
}
