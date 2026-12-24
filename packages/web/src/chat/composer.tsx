// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { ArrowUp, AtSign, FileText, Plus, ScrollText, Square } from "lucide-react";
import { type CSSProperties, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { BotAvatar, chatColors, readLook } from "../bots/avatar.tsx";
import { api, type Bot, errorText, type Thread, useSave } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { fileBlock } from "./file-blocks.ts";
import { insertMention, mentionQuery } from "./mentions.ts";

const TEXT = "thin-scroll whitespace-pre-wrap break-words px-0.5 py-0.5 text-body-lg";
const MAX_CHARS = 32_000;
const NEUTRAL = {
  "--chat-user": "var(--primary)",
  "--chat-user-foreground": "var(--primary-foreground)",
} as CSSProperties;
const draftKey = (threadId: string) => `draft:${threadId}`;

export function Composer({
  thread,
  members,
  connected,
  onOpenSkills,
}: {
  thread: Thread;
  members: Bot[];
  connected: boolean;
  onOpenSkills: () => void;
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
  const [bot] = members;
  const tint = thread.kind === "direct" && bot ? chatColors(readLook(bot.avatar, bot.id)) : NEUTRAL;
  const canSend = draft.trim() !== "" && !send.isPending && connected;

  const submit = () => {
    if (!canSend) return;
    const text = draft;
    setFileProblem("");
    update("");
    send.mutate(text, {
      // Nothing the owner wrote gets lost, unless they already began the next message.
      onError: () => setDraft((current) => current || text),
    });
  };

  /** Read from the text box, because the owner can type while a file is being read. */
  const latest = () => input.current?.value ?? draft;
  /** Puts text where the caret is, for the menu next to the text box. */
  const insert = (text: string) => {
    const now = latest();
    const at = input.current?.selectionStart ?? now.length;
    update(now.slice(0, at) + text + now.slice(at));
    setCaret(at + text.length);
    setClosedAt(null);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(at + text.length, at + text.length);
    });
  };
  const picker = useRef<HTMLInputElement>(null);
  const [fileProblem, setFileProblem] = useState("");
  const addFile = async (file: File) => {
    const text = file.size > 4 * MAX_CHARS ? null : await file.text().catch(() => null);
    if (text === null || text.length + latest().length + 300 > MAX_CHARS) {
      return setFileProblem(`${file.name} is too long for one message.`);
    }
    if (text.includes("\0")) return setFileProblem(`${file.name} is not a text file.`);
    setFileProblem("");
    const before = latest().slice(0, input.current?.selectionStart ?? undefined);
    const lead = before === "" || before.endsWith("\n") ? "" : "\n";
    insert(lead + fileBlock(file.name.replace(/[\n`]/g, " ").slice(0, 200), text));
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
      {fileProblem ? (
        <p role="alert" className="mb-2 px-1 text-body-sm text-muted-foreground">
          {fileProblem}
        </p>
      ) : null}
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
        className={`grid content-end items-center rounded-[26px] border border-border bg-background ps-2.5 pe-2.5 transition-[border-color,box-shadow] focus-within:border-input focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--foreground)_4%,transparent)] data-[expanded=true]:rounded-[18px] dark:bg-card ${expanded ? "grid-cols-[max-content_1fr] gap-2 pt-3 pb-[9px]" : "grid-cols-[max-content_minmax(0,1fr)_max-content] gap-x-3 py-[9px]"}`}
      >
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                size="icon"
                aria-label="Add to message"
                className={`rounded-full text-foreground/80 ${expanded ? "row-start-2" : ""}`}
              />
            }
          >
            <Plus size={16} strokeWidth={1.75} />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-[220px]">
            <DropdownMenuItem onClick={() => picker.current?.click()}>
              <FileText />
              Text file
            </DropdownMenuItem>
            {thread.kind === "group" ? (
              <DropdownMenuItem
                onClick={() => insert(draft === "" || /\s$/.test(draft) ? "@" : " @")}
              >
                <AtSign />
                Mention a bot
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={onOpenSkills}>
              <ScrollText />
              Skills
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <input
          ref={picker}
          type="file"
          hidden
          accept="text/*,.md,.csv,.json,.log,.yml,.yaml,.toml,.ts,.tsx,.js,.py,.sql"
          aria-label="Text file"
          onChange={({ target }) => {
            const [file] = target.files ?? [];
            target.value = "";
            if (file) void addFile(file);
          }}
        />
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
          maxLength={MAX_CHARS}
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
          className={`${TEXT} ${expanded ? "col-span-2 row-start-1 px-1.5" : ""} block max-h-50 min-h-[24px] w-full resize-none overflow-y-auto bg-transparent caret-foreground outline-none placeholder:text-muted-foreground selection:bg-ring/30`}
        />
        <div className={`flex items-center gap-2 justify-self-end ${second}`}>
          <Button
            size="icon"
            aria-label="Send"
            disabled={!canSend}
            onClick={submit}
            style={tint}
            className="shrink-0 rounded-full bg-chat-user text-chat-user-foreground transition-transform hover:bg-chat-user/90 active:scale-95 disabled:bg-primary-disabled disabled:text-foreground/30 disabled:opacity-100"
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
