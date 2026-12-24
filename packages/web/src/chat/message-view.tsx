// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { Check, ChevronDown, Copy, FileText, RotateCcw } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { type Artifact, api, type Bot, type Message, useSave } from "../lib/api.ts";
import { dropDraft, useDraft } from "../lib/live.ts";
import { cn } from "../lib/utils.ts";
import { Button } from "../ui/button.tsx";
import { IconTooltip } from "../ui/icon-tooltip.tsx";
import { ArtifactCard } from "./artifact.tsx";
import { ownParts } from "./file-blocks.ts";
import { Markdown } from "./markdown.tsx";

export function MessageView({
  message,
  bot,
  named,
  artifacts = [],
  latest,
  onOpenModels,
}: {
  message: Message;
  /** Missing for the owner and for a deleted bot. */
  bot: Bot | undefined;
  named: boolean;
  artifacts?: Artifact[] | undefined;
  latest: boolean;
  onOpenModels: () => void;
}) {
  const own = message.author === "owner";
  const working = message.status === "queued" || message.status === "running";
  const draft = useDraft(message.id);
  useEffect(() => {
    if (!working) dropDraft(message.id);
  }, [working, message.id]);
  const text = message.text || (working ? draft : "");
  const look = readLook(bot?.avatar ?? "", bot?.id ?? message.authorName);
  return (
    <div className="group/message relative hover:z-[1]">
      <div className={`relative flex ${own ? "justify-end" : "justify-start"}`}>
        <div
          className={cn(
            "relative w-fit min-w-0",
            own
              ? "max-w-[min(84%,calc(100%_-_8rem),39rem)] [@media(hover:none)]:max-w-[min(84%,39rem)]"
              : "max-w-[min(88%,calc(100%_-_8rem),39rem)] [@media(hover:none)]:max-w-[min(88%,39rem)]",
          )}
        >
          {named ? (
            <div
              dir="auto"
              className="mt-2 mb-1.5 flex items-center gap-2 text-body-sm font-semibold tracking-tight"
              style={
                {
                  color: `color-mix(in oklab, ${look.color} 60%, var(--foreground))`,
                } as CSSProperties
              }
            >
              <BotAvatar look={look} size={22} />
              {message.authorName}
            </div>
          ) : null}
          {text ? (
            <div className="relative w-fit max-w-full">
              <div
                dir="auto"
                className={cn(
                  "max-w-full rounded-2xl px-4 py-2.5 text-body-lg",
                  own
                    ? "bg-chat-user whitespace-pre-wrap text-chat-user-foreground wrap-anywhere"
                    : "bg-muted text-foreground",
                )}
              >
                {own ? <OwnText text={text} /> : <Markdown text={text} />}
              </div>
              {working ? null : <HoverActions message={message} />}
            </div>
          ) : null}
          {working && !text ? (
            <div role="status" className="flex items-center gap-2.5 py-1">
              <BotAvatar look={look} size={32} mood="thinking" />
              <span className="text-body text-muted-foreground">
                {message.authorName} is thinking…
              </span>
            </div>
          ) : null}
          {artifacts.length > 0 ? (
            <div className={cn("flex flex-col items-start gap-2", text && "mt-2")}>
              {artifacts.map((artifact) => (
                <ArtifactCard key={artifact.id} artifact={artifact} />
              ))}
            </div>
          ) : null}
          {message.status === "stopped" ? (
            <p className="mt-1.5 px-1 text-label text-muted-foreground">Stopped</p>
          ) : null}
          {message.status === "failed" ? (
            <Failure message={message} canRetry={latest} onOpenModels={onOpenModels} />
          ) : null}
        </div>
      </div>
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
      <details key={index} className="group/file my-1 rounded-lg bg-black/20 text-body-sm">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-2.5 py-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-current">
          <FileText size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">{part.file}</span>
          <ChevronDown
            size={14}
            aria-hidden="true"
            className="shrink-0 transition-transform group-open/file:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <pre className="thin-scroll max-h-60 overflow-auto px-2.5 pb-2.5 font-mono text-label whitespace-pre-wrap">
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
      className="mt-1.5 rounded-[14px] border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-body-sm text-foreground"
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

export function useCopy() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = (text: string) =>
    void navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return [copied, copy] as const;
}

function HoverActions({ message }: { message: Message }) {
  const own = message.author === "owner";
  const [copied, copy] = useCopy();
  return (
    <div
      className={cn(
        "absolute top-1/2 z-10 flex -translate-y-1/2 items-center gap-1 transition-opacity [@media(hover:none)]:hidden",
        own ? "end-full me-1 flex-row-reverse" : "start-full ms-1",
        copied ? "" : "opacity-0 focus-within:opacity-100 group-hover/message:opacity-100",
      )}
    >
      <IconTooltip label={copied ? "Copied" : "Copy"}>
        <button
          type="button"
          aria-label={copied ? "Copied" : "Copy message"}
          onClick={() => copy(message.text)}
          className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {copied ? <Check size={15} strokeWidth={1.7} /> : <Copy size={15} strokeWidth={1.7} />}
        </button>
      </IconTooltip>
      <time
        dateTime={new Date(message.createdAt).toISOString()}
        className="text-caption whitespace-nowrap text-muted-foreground tabular-nums"
      >
        {new Date(message.createdAt).toLocaleTimeString(undefined, {
          hour: "numeric",
          minute: "2-digit",
        })}
      </time>
    </div>
  );
}
