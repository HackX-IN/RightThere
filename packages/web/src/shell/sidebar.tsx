// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  LogOut,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { BotAvatar, GroupAvatar, type Mood, readLook } from "../bots/avatar.tsx";
import { READY_BOTS, type ReadyBot } from "../bots/ready-bots.ts";
import { api, type Bot, type Thread, useSave } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";
import { hasMod, shortcutKey } from "../lib/keys.ts";
import { setPreference, usePreference } from "../lib/preferences.ts";
import { rosterTime } from "../lib/time.ts";
import { cn } from "../lib/utils.ts";
import { type SettingsSection, settingsPages } from "../settings/sections.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "../ui/command.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "../ui/context-menu.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { IconTooltip } from "../ui/icon-tooltip.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx";
import { previewOf } from "./describe.ts";
import { ConfirmDialog, RenameDialog } from "./dialogs.tsx";
import { openThread, useOpenThreadId } from "./route.ts";
import { rank, SearchPalette } from "./search-palette.tsx";
import { isUnread } from "./unread.ts";
import { useWidth } from "./use-width.ts";
import { WindowButtons } from "./window-buttons.tsx";

interface Props {
  bots: Bot[];
  threads: Thread[] | undefined;
  failed: boolean;
  onRetry: () => void;
  connected: boolean;
  openId: string | null;
  seen: Record<string, number>;
  drawer: boolean;
  onCloseDrawer: () => void;
  onOpen: (id: string) => void;
  onCreateBot: (ready?: ReadyBot) => void;
  onCreateGroup: () => void;
  /** With the bot of the open chat. */
  onNewChat: () => void;
  onSettings: (section: SettingsSection) => void;
  onSkills: () => void;
  onSignOut: () => void;
}

// On a Mac the folded list is as wide as the window buttons need to sit in its middle.
const MINI = desktop?.platform === "darwin" ? 92 : 84;
const PINS = "pinned-chats";
/** An icon in here lines up with the characters in the same list. */
const SLOT = "flex size-[22px] shrink-0 items-center justify-center";

export function Sidebar(props: Props) {
  const { threads, bots, drawer, onCloseDrawer } = props;
  const { width, handle } = useWidth("sidebar-width", 280, 240, 400, 1);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("sidebar") === "mini");
  const [searching, setSearching] = useState(false);
  const [pins, setPins] = useState<string[]>(readPins);
  const mini = collapsed && !drawer;
  const list = useRef<HTMLDivElement>(null);
  // In a long list the open chat could be out of sight, for example after a search.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these say when to look again.
  useEffect(() => {
    list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [props.openId, mini]);
  const togglePin = (id: string) => {
    const next = pins.includes(id) ? pins.filter((pin) => pin !== id) : [...pins, id];
    localStorage.setItem(PINS, JSON.stringify(next));
    setPins(next);
  };
  const toggle = () => {
    localStorage.setItem("sidebar", collapsed ? "full" : "mini");
    setCollapsed(!collapsed);
  };
  const fold = useRef(toggle);
  fold.current = toggle;
  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      if (!hasMod(event) || event.shiftKey || event.altKey) return;
      const key = shortcutKey(event);
      if (key !== "k" && key !== "b") return;
      event.preventDefault();
      if (key === "k") setSearching((shown) => !shown);
      else fold.current();
    };
    addEventListener("keydown", open);
    return () => removeEventListener("keydown", open);
  }, []);
  const pinned = pins.flatMap((id) => threads?.find((thread) => thread.id === id) ?? []);
  const row = (thread: Thread, shape?: "sub") => (
    <Row
      key={thread.id}
      {...props}
      thread={thread}
      shape={shape ?? (mini ? "mini" : pins.includes(thread.id) ? "tile" : "row")}
      pinned={pins.includes(thread.id)}
      onPin={() => togglePin(thread.id)}
    />
  );
  const rest = threads?.filter(({ id }) => !pins.includes(id));
  const groups = rest?.filter(({ kind }) => kind === "group") ?? [];

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onCloseDrawer}
        className={`absolute inset-0 z-30 bg-overlay transition-opacity duration-200 ease-out motion-reduce:transition-none md:hidden ${drawer ? "" : "pointer-events-none opacity-0"}`}
      />
      <nav
        aria-label="Chats"
        onKeyDown={(event) => {
          const inside = event.currentTarget.contains(event.target as Node);
          if (event.key === "Escape" && drawer && inside) onCloseDrawer();
        }}
        style={{ "--sidebar": `${mini ? MINI : width}px` } as CSSProperties}
        className={`z-40 flex min-h-0 w-(--sidebar) shrink-0 flex-col border-e-[0.5px] border-edge bg-panel text-ink duration-[240ms] ease-[cubic-bezier(.32,.72,0,1)] has-[[role=separator]:active]:transition-none motion-reduce:transition-none max-md:absolute max-md:inset-y-0 max-md:start-0 max-md:w-[min(calc(100%-48px),316px)] max-md:transition-[translate,visibility] md:relative md:transition-[width] ${drawer ? "max-md:shadow-2xl" : "max-md:invisible max-md:-translate-x-full"}`}
      >
        <div
          className={`drag flex shrink-0 overflow-x-clip ${mini ? "flex-col items-center gap-2 pt-[18px] pb-4" : "h-[60px] items-center gap-2 px-4"}`}
        >
          <WindowButtons className={mini ? "mb-2" : "me-auto"} />
          {/* Room for the window buttons that the Mac draws over this corner. */}
          {desktop?.platform === "darwin" ? (
            <span className={mini ? "h-7 shrink-0" : "me-auto"} />
          ) : null}
          {desktop || mini ? (
            <IconTooltip label="Search" side="bottom">
              <Button
                variant="round"
                size="icon-lg"
                aria-label="Search"
                onClick={() => setSearching(true)}
              >
                <Search />
              </Button>
            </IconTooltip>
          ) : (
            <button
              type="button"
              onClick={() => setSearching(true)}
              className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full bg-ink/[0.06] ps-3 pe-1.5 text-body-sm text-ink-secondary outline-none hover:bg-ink/[0.09] focus-visible:outline-2 focus-visible:outline-focus"
            >
              <Search className="size-4" aria-hidden="true" />
              Search
            </button>
          )}
          <CreateMenu {...props} mini={mini} />
        </div>
        <div
          ref={list}
          className={`scroll-fade-b flex min-h-0 flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto overscroll-contain px-2 pb-2 ${mini ? "animate-swap-a" : "animate-swap-b"}`}
        >
          {pinned.length > 0 ? (
            <div className={mini ? "contents" : "mb-1 flex flex-wrap justify-center gap-1"}>
              {pinned.map((thread) => row(thread))}
            </div>
          ) : null}
          {byBot(rest ?? []).map((chats) => {
            const [newest] = chats;
            if (!newest) return null;
            if (chats.length === 1) return row(newest);
            if (mini) return row(chats.find(({ id }) => id === props.openId) ?? newest);
            return <BotChats key={newest.botIds[0]} {...props} chats={chats} row={row} />;
          })}
          {groups.length > 0 && !mini ? (
            <h2 className="flex items-center gap-2 px-2 pt-4 pb-1.5 text-label font-medium text-ink-secondary after:h-px after:flex-1 after:bg-edge">
              Group chats
            </h2>
          ) : null}
          {groups.map((thread) => row(thread))}
          {threads === undefined && !props.failed && !mini
            ? [0, 1, 2].map((index) => (
                <div key={index} className="flex h-[54px] items-center gap-2.5 px-2">
                  <span className="size-9 rounded-full bg-ink/[0.06]" />
                  <span className="h-3 flex-1 rounded-full bg-ink/[0.06]" />
                </div>
              ))
            : null}
          {props.failed && !mini ? (
            <div role="alert" className="px-2 py-2 text-body-sm text-ink-secondary">
              Could not load your chats.
              <Button variant="outline" size="sm" className="mt-2 flex" onClick={props.onRetry}>
                Try again
              </Button>
            </div>
          ) : null}
          {mini || !threads || threads.length === 0 ? null : <Suggestions {...props} />}
          {threads?.length === 0 && !mini ? (
            <p className="px-2 py-2 text-body-sm text-ink-secondary">
              No chats yet. Use + to start one.
            </p>
          ) : null}
        </div>
        <Offline connected={props.connected} mini={mini} />
        <Footer {...props} mini={mini} />
        {mini ? null : (
          <hr
            {...handle}
            aria-label="Resize sidebar"
            className="absolute inset-y-0 -end-1 z-50 m-0 hidden h-full w-2 cursor-col-resize touch-none border-0 select-none hover:bg-edge focus-visible:bg-edge focus-visible:outline-none md:block"
          />
        )}
        <button
          type="button"
          aria-label={mini ? "Expand sidebar" : "Collapse sidebar"}
          onClick={toggle}
          className={`${mini && desktop?.platform === "darwin" ? "top-[54px]" : "top-3"} absolute -end-4 z-50 hidden h-9 w-4 cursor-pointer after:absolute after:-inset-y-1.5 after:-start-1 after:-end-3 place-items-center rounded-e-lg border-[0.5px] border-s-0 border-edge bg-panel text-ink-secondary transition-colors duration-150 outline-none hover:text-ink focus-visible:text-ink focus-visible:outline-2 focus-visible:outline-focus md:grid`}
        >
          <ChevronLeft
            className={`size-3.5 transition-transform duration-[240ms] motion-reduce:transition-none ${mini ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </button>
      </nav>
      <SearchPalette
        open={searching}
        onOpenChange={setSearching}
        bots={bots}
        threads={threads}
        openId={props.openId}
        onOpen={props.onOpen}
        onNewChat={props.onNewChat}
        onCreateBot={() => props.onCreateBot()}
        onCreateGroup={props.onCreateGroup}
        onSettings={props.onSettings}
        onSkills={props.onSkills}
      />
    </>
  );
}

/** A list with room left shows who else could join. */
function Suggestions({ bots, onCreateBot }: Props) {
  const shown = usePreference("suggestions") === "on" && bots.length < 5;
  const free = READY_BOTS.filter(
    ({ name, role }) => !bots.some((bot) => bot.role === role || bot.name === name),
  );
  if (!shown || free.length === 0) return null;
  return (
    <section aria-label="Suggested teammates" className="mt-auto animate-rise pt-4">
      <div className="flex items-center gap-2 px-2 pb-1.5 text-label font-medium text-ink-secondary">
        <h2 className="flex flex-1 items-center gap-2 after:h-px after:flex-1 after:bg-edge">
          Add a teammate
        </h2>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Hide suggestions"
          onClick={() => setPreference("suggestions", "off")}
        >
          <X />
        </Button>
      </div>
      {free.slice(0, 6 - bots.length).map((ready) => (
        <button
          key={ready.name}
          type="button"
          onClick={() => onCreateBot(ready)}
          className="press group/ready flex min-h-[54px] w-full items-center gap-2.5 rounded-xl px-2 text-start outline-none hover:bg-raised/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          <BotAvatar look={ready.look} size={36} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-medium">{ready.name}</span>
            <span className="block truncate text-body-sm text-ink-secondary">{ready.job}</span>
          </span>
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink/[0.06] text-ink-secondary group-hover/ready:bg-ink group-hover/ready:text-app">
            <Plus aria-hidden="true" className="size-3.5" />
          </span>
        </button>
      ))}
    </section>
  );
}

function readPins(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PINS) ?? "[]");
    return Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function moodOf(thread: Thread, connected: boolean): Mood {
  if (!connected) return "asleep";
  const status = thread.last?.status;
  if (status === "queued") return "thinking";
  if (status === "running") return "writing";
  return status === "failed" ? "sad" : "idle";
}

/** How a chat is doing, on the corner of its character. */
function Badge({ thread, unread, tile }: { thread: Thread; unread: boolean; tile: boolean }) {
  const status = thread.last?.status;
  const colour = thread.waiting
    ? "bg-warning"
    : status === "running"
      ? "bg-success"
      : status === "queued"
        ? "bg-ink-tertiary"
        : status === "failed"
          ? "bg-danger"
          : unread
            ? "bg-blue"
            : null;
  return colour ? (
    <span
      aria-hidden="true"
      className={`absolute -end-0.5 -bottom-0.5 rounded-full ring-2 ring-(--tile) ${tile ? "size-3" : "size-2.5"} ${colour}`}
    />
  ) : null;
}

/** The chats with one bot together, in the order of their newest message. */
export function byBot(threads: Thread[]): Thread[][] {
  const groups = new Map<string, Thread[]>();
  for (const thread of threads) {
    if (thread.kind !== "direct") continue;
    const key = thread.botIds[0] ?? thread.id;
    groups.set(key, [...(groups.get(key) ?? []), thread]);
  }
  return [...groups.values()];
}

const SHOWN_CHATS = 5;

/** One bot with several chats: its newest message, and the chats below when it is unfolded. */
function BotChats({
  chats,
  row,
  bots,
  openId,
  seen,
  connected,
  onOpen,
}: Props & { chats: Thread[]; row: (thread: Thread, shape: "sub") => ReactNode }) {
  const [newest] = chats;
  const botId = newest?.botIds[0] ?? "";
  const bot = bots.find(({ id }) => id === botId);
  const inside = chats.some(({ id }) => id === openId);
  // Unfolded while one of them is open, until the owner says otherwise.
  const [choice, setChoice] = useState<boolean | null>(null);
  const [all, setAll] = useState(false);
  const unfolded = choice ?? inside;
  const id = useId();
  if (!newest || !bot) return null;
  const unread = chats.filter((chat) => isUnread(chat, seen)).length;
  const busy = chats.find(({ last }) => last?.status === "running" || last?.status === "queued");
  const shown = chats.filter((chat, index) => all || index < SHOWN_CHATS || chat.id === openId);
  return (
    <div className="shrink-0">
      <div
        className={`group/row relative rounded-xl ${inside && !unfolded ? "bg-raised [--tile:var(--raised)]" : "[--tile:var(--panel)] hover:bg-ink/[0.06] hover:[--tile:color-mix(in_srgb,var(--panel),var(--ink)_6%)]"}`}
      >
        <button
          type="button"
          onClick={() => {
            setChoice(true);
            if (!inside) onOpen(newest.id);
          }}
          className="press flex h-[54px] w-full items-center gap-2.5 rounded-xl ps-2 pe-9 text-start outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          <span className="relative shrink-0">
            <BotAvatar
              look={readLook(bot.avatar, bot.id)}
              size={36}
              mood={moodOf(busy ?? newest, connected)}
            />
            <Badge thread={busy ?? newest} unread={unread > 0} tile={false} />
          </span>
          <span className="block min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span dir="auto" className="min-w-0 truncate text-body font-medium">
                {bot.name}
              </span>
              {unread > 0 ? <span className="sr-only"> (unread)</span> : null}
              <span className="ms-auto shrink-0 text-label text-ink-tertiary tabular-nums">
                {rosterTime(newest.updatedAt)}
              </span>
            </span>
            <span dir="auto" className="block truncate text-body-sm text-ink-secondary">
              {unfolded ? `${chats.length} chats` : previewOf(newest)}
            </span>
          </span>
        </button>
        <IconTooltip label={`Chats with ${bot.name}`}>
          <button
            type="button"
            aria-expanded={unfolded}
            aria-controls={id}
            aria-label={`Chats with ${bot.name}`}
            onClick={() => setChoice(!unfolded)}
            className="absolute end-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-ink-tertiary outline-none hover:bg-ink/[0.08] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
          >
            <ChevronRight
              aria-hidden="true"
              className={`size-4 transition-transform duration-200 motion-reduce:transition-none ${unfolded ? "rotate-90" : "rtl:-scale-x-100"}`}
            />
          </button>
        </IconTooltip>
      </div>
      {unfolded ? (
        <div id={id} className="chat-tree mt-0.5 mb-1 animate-rise">
          {shown.map((chat) => (
            <div key={chat.id} className="chat-branch">
              {row(chat, "sub")}
            </div>
          ))}
          {chats.length > SHOWN_CHATS ? (
            <button
              type="button"
              onClick={() => setAll(!all)}
              className="ms-11 h-7 rounded-lg px-2.5 text-label text-ink-secondary outline-none hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
            >
              {all ? "Show fewer" : `Show ${chats.length - SHOWN_CHATS} more`}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Row({
  thread,
  bots,
  threads,
  openId,
  seen,
  shape,
  pinned,
  connected,
  onOpen,
  onPin,
}: Props & {
  thread: Thread;
  shape: "row" | "tile" | "mini" | "sub";
  pinned: boolean;
  onPin: () => void;
}) {
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  const members = thread.botIds.flatMap((id) => bots.find((bot) => bot.id === id) ?? []);
  const [bot] = members;
  const direct = thread.kind === "direct" && bot !== undefined;
  const name = direct ? bot.name : thread.title;
  // Several chats with one bot are told apart by their title. So is one that the owner renamed.
  const titled =
    direct &&
    (thread.title !== bot.name ||
      threads?.some(
        (other) => other.id !== thread.id && other.kind === "direct" && other.botIds[0] === bot.id,
      ));
  const unread = isUnread(thread, seen);
  const mood = moodOf(thread, connected);
  const selected = thread.id === openId;
  const size = shape === "tile" ? 60 : 36;
  const face = (
    <span className="relative shrink-0">
      {direct ? (
        <BotAvatar look={readLook(bot.avatar, bot.id)} size={size} mood={mood} />
      ) : (
        <GroupAvatar
          members={members.map(({ avatar, id }) => readLook(avatar, id))}
          size={size}
          mood={mood}
        />
      )}
      <Badge thread={thread} unread={unread} tile={shape === "tile"} />
    </span>
  );
  const button = (
    <ContextMenuTrigger
      render={<button type="button" />}
      aria-label={
        shape === "row" || shape === "sub" ? undefined : `${name}${unread ? " (unread)" : ""}`
      }
      aria-current={selected ? "page" : undefined}
      data-chat={thread.id}
      onClick={() => onOpen(thread.id)}
      className={cn(
        "press flex items-center rounded-xl text-start outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
        selected
          ? "bg-raised [--tile:var(--raised)]"
          : "[--tile:var(--panel)] hover:bg-ink/[0.06] hover:[--tile:color-mix(in_srgb,var(--panel),var(--ink)_6%)]",
        shape === "tile" && "h-[88px] w-[95px] flex-col justify-end px-2 pt-1 pb-1",
        shape === "mini" && "mx-auto size-13 shrink-0 justify-center",
        shape === "row" && "h-[54px] w-full gap-2.5 px-2",
        shape === "sub" && "h-8 w-full gap-2 rounded-lg px-2.5",
      )}
    >
      {shape === "sub" ? (
        <>
          <span className="relative shrink-0">
            <MessageCircle
              aria-hidden="true"
              className={`size-3.5 ${selected || unread ? "text-ink" : "text-ink-tertiary"}`}
              strokeWidth={1.75}
            />
            {unread || mood === "thinking" ? (
              <span
                aria-hidden="true"
                className={`absolute -end-0.5 -top-0.5 size-2 rounded-full bg-blue ring-2 ring-(--tile) ${unread ? "" : "animate-pulse"}`}
              />
            ) : null}
          </span>
          <span
            dir="auto"
            className={`min-w-0 flex-1 truncate text-body-sm ${selected || unread ? "font-medium text-ink" : "text-ink-secondary"}`}
          >
            {direct && thread.title === name ? "First chat" : thread.title}
          </span>
          {unread ? <span className="sr-only"> (unread)</span> : null}
          <span className="shrink-0 text-label text-ink-tertiary tabular-nums group-focus-within/row:opacity-0 group-hover/row:opacity-0">
            {rosterTime(thread.updatedAt)}
          </span>
        </>
      ) : (
        face
      )}
      {shape === "tile" ? (
        <span dir="auto" className="w-full truncate text-center text-label">
          {name}
        </span>
      ) : null}
      {shape === "row" ? (
        <span className="block min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span dir="auto" className="max-w-[60%] shrink-0 truncate text-body font-medium">
              {name}
            </span>
            {titled ? (
              <span className="min-w-0 truncate text-body-sm text-ink-secondary">
                {thread.title}
              </span>
            ) : null}
            {unread ? <span className="sr-only"> (unread)</span> : null}
            <span className="ms-auto shrink-0 text-label text-ink-tertiary tabular-nums group-focus-within/row:opacity-0 group-hover/row:opacity-0">
              {rosterTime(thread.updatedAt)}
            </span>
          </span>
          <span
            dir="auto"
            className={`block truncate text-body-sm ${thread.last?.status === "failed" ? "text-danger" : unread ? "text-ink" : "text-ink-secondary"}`}
          >
            {previewOf(thread)}
          </span>
        </span>
      ) : null}
    </ContextMenuTrigger>
  );
  const actions = [
    { icon: pinned ? PinOff : Pin, label: pinned ? "Unpin" : "Pin", run: onPin },
    { icon: Pencil, label: "Rename chat", run: () => setDialog("rename") },
    { icon: Trash2, label: "Delete chat", run: () => setDialog("delete"), danger: true },
  ];
  return (
    <>
      <div className={shape === "tile" ? "group/row relative" : "group/row relative shrink-0"}>
        <ContextMenu>
          {shape === "mini" ? (
            <IconTooltip label={name} side="right">
              {button}
            </IconTooltip>
          ) : (
            button
          )}
          <ContextMenuContent className="w-48">
            {actions.map(({ icon: Icon, label, run, danger }) => (
              <ContextMenuItem
                key={label}
                variant={danger ? "destructive" : "default"}
                onClick={run}
              >
                <Icon />
                {label}
              </ContextMenuItem>
            ))}
          </ContextMenuContent>
        </ContextMenu>
        {shape === "row" || shape === "sub" ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`More for ${name}`}
              className={`absolute end-[5px] ${shape === "sub" ? "top-1" : "top-[7px]"} grid size-6 place-items-center rounded-lg text-ink-secondary opacity-0 outline-none group-hover/row:opacity-100 hover:bg-ink/[0.08] hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus data-popup-open:opacity-100`}
            >
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {actions.map(({ icon: Icon, label, run, danger }) => (
                <DropdownMenuItem
                  key={label}
                  variant={danger ? "destructive" : "default"}
                  onClick={run}
                >
                  <Icon />
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {dialog === "rename" ? (
        <RenameDialog
          title="Rename chat"
          value={thread.title}
          maxLength={120}
          onClose={() => setDialog(null)}
          onSave={(title) => api.threads.rename({ id: thread.id, title })}
        />
      ) : null}
      {dialog === "delete" ? (
        <DeleteChatDialog thread={thread} onClose={() => setDialog(null)} />
      ) : null}
    </>
  );
}

export function DeleteChatDialog({ thread, onClose }: { thread: Thread; onClose: () => void }) {
  const openId = useOpenThreadId();
  const remove = useSave(
    () => api.threads.delete({ id: thread.id }),
    () => {
      if (openId === thread.id) openThread(null);
      onClose();
    },
  );
  return (
    <ConfirmDialog
      title={`Delete "${thread.title}"?`}
      description="Its messages and artifacts are deleted for good. Your bots and what they remember stay."
      confirmLabel="Delete chat"
      busy={remove.isPending}
      failed={remove.isError}
      onCancel={onClose}
      onConfirm={() => remove.mutate(undefined)}
    />
  );
}

function CreateMenu({
  bots,
  threads,
  mini,
  onCreateBot,
  onCreateGroup,
  onOpen,
}: Props & { mini: boolean }) {
  const [open, setOpen] = useState(false);
  const start = useSave(async (bot: Bot) => {
    const known = threads?.find(({ kind, botIds }) => kind === "direct" && botIds[0] === bot.id);
    return known ?? api.threads.create({ title: bot.name, botIds: [bot.id] });
  });
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <IconTooltip label="Create" side={mini ? "right" : "top"}>
        <PopoverTrigger render={<Button variant="round" size="icon-lg" />} aria-label="Create">
          <Plus />
        </PopoverTrigger>
      </IconTooltip>
      <PopoverContent
        align="end"
        className="w-[min(320px,calc(100vw-2rem))] gap-0 overflow-hidden p-0"
      >
        <Command
          label="Search bots"
          filter={rank}
          className="h-auto rounded-none border-0 bg-transparent p-0"
        >
          <CommandInput placeholder="Search" />
          <CommandList className="p-1">
            <CommandEmpty>No bots match</CommandEmpty>
            <CommandGroup>
              <CommandItem keywords={["New bot"]} className="gap-2" onSelect={run(onCreateBot)}>
                <span className={SLOT}>
                  <Plus size={16} strokeWidth={1.8} aria-hidden="true" />
                </span>
                New bot
              </CommandItem>
              <CommandItem
                keywords={["New group chat"]}
                className="gap-2"
                disabled={bots.length < 2}
                onSelect={run(onCreateGroup)}
              >
                <span className={SLOT}>
                  <Users size={16} strokeWidth={1.8} aria-hidden="true" />
                </span>
                New group chat
              </CommandItem>
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup>
              {bots.map((bot) => (
                <CommandItem
                  key={bot.id}
                  value={bot.id}
                  keywords={[bot.name]}
                  className="gap-2"
                  onSelect={run(() => start.mutate(bot, { onSuccess: ({ id }) => onOpen(id) }))}
                >
                  <BotAvatar look={readLook(bot.avatar, bot.id)} size={22} />
                  <span className="min-w-0 flex-1 truncate">{bot.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** The rest is one step further, in Settings. */
const IN_MENU: SettingsSection[] = ["general", "usage", "activity", "shortcuts"];
const MENU = settingsPages.filter(({ id }) => IN_MENU.includes(id));

function Footer({ mini, onSettings, onSkills, onSignOut }: Props & { mini: boolean }) {
  const owner = useQuery({ queryKey: ["owner"], queryFn: () => api.owner.get() });
  // The first letters of the first and last word of the owner's name, if they gave one.
  const words = owner.data?.name.trim().split(/\s+/).filter(Boolean) ?? [];
  const initials = [words[0], words.length > 1 ? words.at(-1) : undefined]
    .map((word) => [...(word ?? "")][0] ?? "")
    .join("")
    .toUpperCase();
  return (
    <div
      className={`flex shrink-0 items-center gap-2 border-t-[0.5px] border-edge pt-3 pb-4 ${mini ? "flex-col px-1" : "px-3"}`}
    >
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="round" size="icon-lg" />} aria-label="Menu">
          {initials ? (
            <span
              aria-hidden="true"
              className="text-label font-medium tracking-wide text-ink-secondary"
            >
              {initials}
            </span>
          ) : (
            <UserRound />
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-56">
          {MENU.map(({ id, label, icon: Icon }) => (
            <DropdownMenuItem key={id} onClick={() => onSettings(id)}>
              <Icon />
              {id === "general" ? "Settings" : label}
            </DropdownMenuItem>
          ))}
          {desktop ? null : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onSignOut}>
                <LogOut />
                Sign out
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {mini ? null : (
        <Button
          variant="ghost"
          size="lg"
          // The logos make room first when the sidebar is narrow, then the words are cut short.
          className="@container min-w-0 flex-1 gap-1.5 overflow-hidden px-1"
          onClick={() => onSettings("tools")}
        >
          <span className="truncate">Connect apps</span>
          <span
            aria-hidden="true"
            className="hidden shrink-0 items-center gap-0.5 text-ink-tertiary @min-[9rem]:flex"
          >
            {["gmail", "calendar", "slack"].map((id) => (
              <AppLogo
                key={id}
                id={id}
                className="size-3.5 rounded-none bg-transparent [&_svg]:size-3"
              />
            ))}
          </span>
        </Button>
      )}
      <IconTooltip label="Skills" side={mini ? "right" : "top"}>
        <Button variant="ghost" size="icon-lg" aria-label="Skills" onClick={onSkills}>
          <Sparkles />
        </Button>
      </IconTooltip>
    </div>
  );
}

export function Offline({ connected, mini }: { connected: boolean; mini: boolean }) {
  const [shown, setShown] = useState(false);
  // A short break is not worth telling.
  useEffect(() => {
    if (connected) return setShown(false);
    const timer = setTimeout(() => setShown(true), 1500);
    return () => clearTimeout(timer);
  }, [connected]);
  return (
    <div role="status" className="px-3">
      {shown ? (
        <p className="flex items-center gap-2 rounded-xl border border-edge bg-panel px-3 py-2 text-body-sm text-ink-secondary">
          <span className="size-2 shrink-0 animate-pulse rounded-full bg-warning" />
          <span className={mini ? "sr-only" : ""}>Reconnecting…</span>
        </p>
      ) : null}
    </div>
  );
}
