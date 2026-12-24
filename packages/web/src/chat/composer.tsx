// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { ArrowUp, Square } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, type Bot, errorText, type Thread, useSave } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { insertMention, mentionQuery } from "./mentions.ts";

const TEXT = "thin-scroll whitespace-pre-wrap break-words px-0.5 py-0.5 text-body-lg";
const draftKey = (threadId: string) => `draft:${threadId}`;

export function Composer({
  thread,
  members,
  connected,
}: {
  thread: Thread;
  members: Bot[];
  connected: boolean;
}) {
  const [draft, setDraft] = useState(() => sessionStorage.getItem(draftKey(thread.id)) ?? "");
  const [caret, setCaret] = useState(draft.length);
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const listId = useId();

  // On a phone this would open the keyboard over the chat.
  useEffect(() => {
    if (matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
  }, []);

  const update = (text: string) => {
    setDraft(text);
    sessionStorage.setItem(draftKey(thread.id), text);
  };
  const send = useSave(async (text: string) => {
    try {
      return await api.messages.send({ threadId: thread.id, text: text.trim() });
    } catch (error) {
      // Kept here too, because the owner may have opened another chat by now.
      const key = draftKey(thread.id);
      if (!sessionStorage.getItem(key)) sessionStorage.setItem(key, text);
      throw error;
    }
  });
  const stop = useSave(() => api.messages.stop({ threadId: thread.id }));
  const running = thread.last?.status === "queued" || thread.last?.status === "running";
  const canSend = draft.trim() !== "" && !send.isPending && connected;

  const submit = () => {
    if (!canSend) return;
    const text = draft;
    update("");
    send.mutate(text, {
      // Nothing the owner wrote gets lost, unless they already began the next message.
      onError: () => setDraft((current) => current || text),
    });
  };

  const query = thread.kind === "group" ? mentionQuery(draft, caret) : null;
  const options =
    query && query.start !== closedAt
      ? members.filter(({ name }) => name.toLowerCase().includes(query.text.toLowerCase()))
      : [];
  const picking = options.length > 0;
  const current = Math.min(active, options.length - 1);
  const pick = (bot: Bot | undefined) => {
    if (!query || !bot) return;
    const next = insertMention(draft, query, bot.name);
    update(next.text);
    setCaret(next.caret);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: measures again after every edit.
  useLayoutEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "0";
    const height = box.scrollHeight;
    box.style.height = `${height}px`;
    // Once open, it stays open until emptied, so the box does not jump while typing.
    setExpanded((open) => draft !== "" && (open || height > 30));
  }, [draft, expanded]);

  const name = thread.kind === "group" ? thread.title : (members[0]?.name ?? "");
  const second = expanded ? "row-start-2" : "";
  return (
    <fieldset
      aria-label="Message composer"
      className="relative z-30 m-0 min-w-0 border-0 px-3 pt-0 pb-4 md:px-[max(1.5rem,calc((100%_-_60rem)/2))] md:pb-6"
    >
      {send.isError ? (
        <div
          role="alert"
          className="mb-3 rounded-[14px] border border-destructive/40 bg-destructive/10 px-4 py-2 text-body-sm text-foreground"
        >
          {errorText(send.error, "Your message was not sent. It is still in the box below.")}
        </div>
      ) : null}
      {picking ? (
        <div
          id={listId}
          role="listbox"
          aria-label="Mentions"
          className="mb-2 max-h-80 animate-in overflow-y-auto rounded-[14px] border border-border bg-popover p-1.5 shadow-sm duration-150 fade-in-0 slide-in-from-bottom-1 motion-reduce:animate-none"
        >
          {options.map((bot, index) => (
            <button
              key={bot.id}
              id={`${listId}-${index}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={index === current}
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => setActive(index)}
              onClick={() => pick(bot)}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-body ${index === current ? "bg-accent" : ""}`}
            >
              <BotAvatar look={readLook(bot.avatar, bot.id)} size={22} />
              <span className="truncate font-medium">{bot.name}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div
        data-expanded={expanded}
        className={`grid content-end items-center rounded-[26px] border border-border bg-background ps-4 pe-2.5 transition-colors focus-within:border-input data-[expanded=true]:rounded-[18px] dark:bg-card ${expanded ? "grid-cols-1 gap-2 pt-3 pb-[9px]" : "grid-cols-[minmax(0,1fr)_max-content] gap-x-3.5 py-[9px]"}`}
      >
        <textarea
          ref={input}
          value={draft}
          rows={1}
          dir="auto"
          name="chat-message"
          autoComplete="off"
          placeholder={`Message ${name}`}
          aria-label={`Message ${name}`}
          role="combobox"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={picking}
          aria-controls={picking ? listId : undefined}
          aria-activedescendant={picking ? `${listId}-${current}` : undefined}
          maxLength={32_000}
          onChange={(event) => {
            update(event.target.value);
            setCaret(event.target.selectionStart);
            setActive(0);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (picking) {
              const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
              if (step) {
                event.preventDefault();
                return setActive((current + step + options.length) % options.length);
              }
              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                return pick(options[current]);
              }
              if (event.key === "Escape") {
                event.preventDefault();
                return setClosedAt(query?.start ?? null);
              }
            }
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
            if (event.key === "Escape" && running) stop.mutate(undefined);
          }}
          className={`${TEXT} block max-h-50 min-h-[24px] w-full resize-none overflow-y-auto bg-transparent caret-foreground outline-none placeholder:text-muted-foreground selection:bg-ring/30`}
        />
        <div className={`flex items-center gap-2 justify-self-end ${second}`}>
          <Button
            size="icon"
            aria-label="Send"
            disabled={!canSend}
            onClick={submit}
            className="shrink-0 rounded-full transition-transform active:scale-95 disabled:bg-primary-disabled disabled:text-foreground/30 disabled:opacity-100"
          >
            <ArrowUp size={16} strokeWidth={2.2} />
          </Button>
          {running ? (
            <Button
              variant="outline"
              size="icon"
              aria-label="Stop"
              disabled={stop.isPending}
              onClick={() => stop.mutate(undefined)}
              className="rounded-full border border-border bg-muted text-foreground/80 shadow-sm transition-colors hover:bg-accent hover:text-foreground"
            >
              <Square size={11} strokeWidth={0} fill="currentColor" />
            </Button>
          ) : null}
        </div>
      </div>
    </fieldset>
  );
}
