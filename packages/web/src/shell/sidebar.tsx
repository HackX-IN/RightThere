// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import {
  ChevronDown,
  CircleAlert,
  Database,
  KeyRound,
  LogOut,
  PanelLeft,
  Pencil,
  Plus,
  ScrollText,
  Search,
  Settings,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { BotAvatar, GroupAvatar, type Mood, readLook } from "../bots/avatar.tsx";
import { api, type Bot, type Thread, useSave } from "../lib/api.ts";
import { desktop, onThisComputer } from "../lib/desktop.ts";
import { rosterTime } from "../lib/time.ts";
import type { SettingsSection } from "../settings/settings-dialog.tsx";
import { Button } from "../ui/button.tsx";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../ui/collapsible.tsx";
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
import { IconTooltip } from "../ui/icon-tooltip.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "../ui/input-group.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx";
import { ConfirmDialog, RenameDialog } from "./dialogs.tsx";
import { openThread } from "./route.ts";
import { isUnread } from "./unread.ts";
import { useWidth } from "./use-width.ts";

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
  onCreateBot: () => void;
  onCreateGroup: () => void;
  onSettings: (section: SettingsSection) => void;
  onSkills: () => void;
  onSignOut: () => void;
}

const MINI = 72;

export function Sidebar(props: Props) {
  const { threads, bots, drawer, onCloseDrawer } = props;
  const { width, handle } = useWidth("sidebar-width", 316, 240, 420, 1);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("sidebar") === "mini");
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const mini = collapsed && !drawer;
  const needle = searching ? query.trim().toLowerCase() : "";
  const names = (thread: Thread) =>
    [thread.title, ...thread.botIds.map((id) => bots.find((bot) => bot.id === id)?.name ?? "")]
      .join(" ")
      .toLowerCase();
  const shown = threads?.filter((thread) => !needle || names(thread).includes(needle));

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onCloseDrawer}
        className={`absolute inset-0 z-30 bg-overlay transition-opacity duration-150 ease-out motion-reduce:transition-none md:hidden ${drawer ? "" : "pointer-events-none opacity-0"}`}
      />
      <nav
        aria-label="Chats"
        onKeyDown={(event) => {
          const inside = event.currentTarget.contains(event.target as Node);
          if (event.key === "Escape" && drawer && inside) onCloseDrawer();
        }}
        style={{ width: drawer ? "min(calc(100% - 48px), 316px)" : mini ? MINI : width }}
        className={`title-gap z-40 min-h-0 shrink-0 flex-col border-e border-sidebar-border bg-sidebar text-sidebar-foreground md:relative md:flex ${drawer ? "absolute inset-y-0 start-0 flex" : "hidden"}`}
      >
        <div
          className={`flex items-center [&_button]:text-foreground/80 ${mini ? "flex-col gap-1 pt-2 pb-2" : "justify-end gap-1 px-3 pt-2 pb-2.5"}`}
        >
          {mini ? null : (
            <span className="me-auto ps-2.5 text-body-lg font-semibold tracking-[-0.02em]">
              RightThere
            </span>
          )}
          <IconTooltip
            label={drawer ? "Close" : mini ? "Expand sidebar" : "Collapse sidebar"}
            side="right"
          >
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={
                drawer ? "Close navigation" : mini ? "Expand sidebar" : "Collapse sidebar"
              }
              onClick={() => {
                if (drawer) return onCloseDrawer();
                localStorage.setItem("sidebar", collapsed ? "full" : "mini");
                setCollapsed(!collapsed);
              }}
            >
              <PanelLeft className="size-4" strokeWidth={1.75} />
            </Button>
          </IconTooltip>
          <div className={`flex items-center gap-1 ${mini ? "flex-col" : ""}`}>
            {mini ? null : (
              <IconTooltip label="Search">
                <Button
                  variant="ghost"
                  size="icon-lg"
                  aria-label="Search"
                  aria-pressed={searching}
                  onClick={() => {
                    setSearching(!searching);
                    setQuery("");
                  }}
                >
                  <Search className="size-4" strokeWidth={1.75} />
                </Button>
              </IconTooltip>
            )}
            <CreateMenu {...props} mini={mini} />
          </div>
        </div>
        {searching && !mini ? (
          <InputGroup className="mx-2.5 mb-3 w-auto rounded-xl border border-border bg-card text-muted-foreground focus-within:border-ring dark:bg-input">
            <InputGroupAddon>
              <Search className="size-4" strokeWidth={1.75} />
            </InputGroupAddon>
            <InputGroupInput
              autoFocus
              aria-label="Search chats"
              placeholder="Search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setSearching(false);
              }}
            />
            {query ? (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label="Clear search"
                  onClick={() => setQuery("")}
                >
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            ) : null}
          </InputGroup>
        ) : null}
        <div className="thin-scroll flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 pb-2.5">
          {(["direct", "group"] as const).map((kind) => {
            const rows = shown
              ?.filter((thread) => thread.kind === kind)
              .map((thread) => <Row key={thread.id} {...props} thread={thread} mini={mini} />);
            if (!rows?.length) return null;
            if (mini) return rows;
            return (
              <Section key={kind} name={kind === "direct" ? "Bots" : "Groups"} open={needle !== ""}>
                {rows}
              </Section>
            );
          })}
          {threads === undefined && !props.failed && !mini
            ? [0, 1, 2].map((row) => (
                <div key={row} className="flex items-center gap-3 px-2.5 py-[10px]">
                  <span className="size-10 rounded-full bg-muted" />
                  <span className="h-3 flex-1 rounded bg-muted" />
                </div>
              ))
            : null}
          {props.failed && !mini ? (
            <div role="alert" className="px-2.5 py-2 text-body-sm text-muted-foreground">
              Could not load your chats.
              <Button variant="outline" size="sm" className="mt-2 flex" onClick={props.onRetry}>
                Try again
              </Button>
            </div>
          ) : null}
          {shown?.length === 0 && !mini ? (
            <p className="px-2.5 py-2 text-body-sm text-muted-foreground">
              {needle ? "No chats match" : "No chats yet. Use + to start one."}
            </p>
          ) : null}
        </div>
        <Footer {...props} mini={mini} />
        {mini ? null : (
          <hr
            {...handle}
            aria-label="Resize sidebar"
            className="absolute inset-y-0 -end-1 z-50 m-0 hidden h-full w-2 cursor-col-resize touch-none select-none border-0 hover:bg-sidebar-border focus-visible:bg-sidebar-border focus-visible:outline-none md:block"
          />
        )}
      </nav>
    </>
  );
}

export function moodOf(thread: Thread, connected: boolean): Mood {
  if (!connected) return "asleep";
  const status = thread.last?.status;
  if (status === "queued") return "thinking";
  if (status === "running") return "writing";
  return status === "failed" ? "sad" : "idle";
}

function previewOf({ last, kind }: Thread): string {
  if (!last) return "Say hello";
  if (last.status === "queued") return "Thinking…";
  if (last.status === "running") return "Writing…";
  if (last.status === "failed") return "Could not reply";
  const text = last.preview
    .replace(/[*_`#>|]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (last.author === "owner") return `You: ${text}`;
  return kind === "group" ? `${last.authorName}: ${text}` : text || "Sent an artifact";
}

function Section({ name, open, children }: { name: string; open: boolean; children: ReactNode }) {
  const key = `closed-section:${name}`;
  const [closed, setClosed] = useState(() => localStorage.getItem(key) !== null);
  return (
    <Collapsible
      open={open || !closed}
      onOpenChange={(next) => {
        setClosed(!next);
        if (next) localStorage.removeItem(key);
        else localStorage.setItem(key, "1");
      }}
      className="flex flex-col gap-0.5"
    >
      <CollapsibleTrigger className="group mt-2 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start text-body-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        {name}
        <ChevronDown
          size={14}
          aria-hidden="true"
          className="-rotate-90 transition-transform group-data-panel-open:rotate-0 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-0.5">{children}</CollapsibleContent>
    </Collapsible>
  );
}

function Row({
  thread,
  bots,
  threads,
  openId,
  seen,
  mini,
  connected,
  onOpen,
}: Props & { thread: Thread; mini: boolean }) {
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
  const failed = thread.last?.status === "failed";
  const mood = moodOf(thread, connected);
  const size = 40;
  const row = (
    <ContextMenuTrigger
      render={<button type="button" />}
      aria-label={mini ? `${name}${unread ? " (unread)" : ""}` : undefined}
      aria-current={thread.id === openId ? "page" : undefined}
      onClick={() => onOpen(thread.id)}
      className={`flex items-center text-start outline-none focus-visible:ring-2 focus-visible:ring-ring ${mini ? "mx-auto size-12 justify-center rounded-xl" : "w-full gap-3 rounded-xl px-2.5 py-[10px]"} ${thread.id === openId ? "bg-sidebar-accent" : "hover:bg-accent"}`}
    >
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
        {mini && unread ? (
          <span className="absolute -end-0.5 top-0 size-2 rounded-full bg-unread ring-2 ring-sidebar" />
        ) : null}
      </span>
      {mini ? null : (
        <span className="block min-w-0 flex-1">
          <span className="flex items-center justify-between gap-1.5">
            <span className="flex min-w-0 items-center gap-1.5 overflow-hidden">
              <span
                dir="auto"
                className={`max-w-full shrink-0 truncate text-body-sm text-foreground ${unread ? "font-semibold" : "font-medium"}`}
              >
                {name}
              </span>
              {titled ? (
                <span className="truncate text-label text-muted-foreground">{thread.title}</span>
              ) : null}
              {unread ? <span className="sr-only"> (unread)</span> : null}
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="text-label text-faint-foreground tabular-nums">
                {rosterTime(thread.updatedAt)}
              </span>
              {unread ? (
                <span aria-hidden="true" className="inline-block size-2 rounded-full bg-unread" />
              ) : null}
            </span>
          </span>
          <span
            dir="auto"
            className={`mt-1 flex items-center gap-1 text-label ${failed ? "font-medium text-destructive" : unread ? "font-medium text-foreground/75" : "text-muted-foreground"}`}
          >
            {failed ? <CircleAlert size={12} aria-hidden="true" className="shrink-0" /> : null}
            <span className="truncate">{previewOf(thread)}</span>
          </span>
        </span>
      )}
    </ContextMenuTrigger>
  );
  return (
    <>
      <ContextMenu>
        {mini ? (
          <IconTooltip label={name} side="right">
            {row}
          </IconTooltip>
        ) : (
          row
        )}
        <ContextMenuContent className="w-[220px]">
          <ContextMenuItem onClick={() => setDialog("rename")}>
            <Pencil />
            Rename chat
          </ContextMenuItem>
          <ContextMenuItem variant="destructive" onClick={() => setDialog("delete")}>
            <Trash2 />
            Delete chat
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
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
  const remove = useSave(
    () => api.threads.delete({ id: thread.id }),
    () => {
      openThread(null);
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
  const slot = "flex size-[22px] shrink-0 items-center justify-center";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <IconTooltip label="Create" side={mini ? "right" : "top"}>
        <PopoverTrigger render={<Button variant="ghost" size="icon-lg" />} aria-label="Create">
          <Plus className="size-4" strokeWidth={1.75} />
        </PopoverTrigger>
      </IconTooltip>
      <PopoverContent
        align="end"
        className="w-[min(320px,calc(100vw-2rem))] gap-0 overflow-hidden p-0"
      >
        <Command className="h-auto rounded-none border-0 bg-transparent p-0">
          <CommandInput placeholder="Search" aria-label="Search bots" />
          <CommandList className="p-1">
            <CommandEmpty>No bots match</CommandEmpty>
            <CommandGroup>
              <CommandItem className="gap-2" onSelect={run(onCreateBot)}>
                <span className={slot}>
                  <Plus size={16} strokeWidth={1.8} aria-hidden="true" />
                </span>
                New bot
              </CommandItem>
              <CommandItem
                className="gap-2"
                disabled={bots.length < 2}
                onSelect={run(onCreateGroup)}
              >
                <span className={slot}>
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
                  value={`${bot.name} ${bot.id}`}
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

function Footer({ mini, connected, onSettings, onSkills, onSignOut }: Props & { mini: boolean }) {
  const [open, setOpen] = useState(false);
  const item = (icon: ReactNode, label: string, action: () => void) => (
    <Button
      variant="ghost"
      size="lg"
      className="w-full justify-start gap-2.5 font-normal [&_svg]:text-muted-foreground"
      onClick={() => {
        setOpen(false);
        action();
      }}
    >
      {icon}
      {label}
    </Button>
  );
  return (
    <div
      className={`flex shrink-0 items-center bg-transparent ${mini ? "flex-col gap-2 px-1 py-2" : "gap-3 px-2.5 py-3"}`}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          aria-label="Menu"
          className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-secondary bg-clip-padding text-secondary-foreground outline-none hover:ring-2 hover:ring-foreground/15 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <UserRound size={18} aria-hidden="true" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[295px] max-w-[calc(100vw-69px)] gap-0 p-1">
          {item(<Settings strokeWidth={1.75} />, "Settings", () => onSettings("general"))}
          {item(<ScrollText strokeWidth={1.75} />, "Skills", onSkills)}
          {item(<KeyRound strokeWidth={1.75} />, "Vault", () => onSettings("vault"))}
          {item(<Database strokeWidth={1.75} />, "Backup", () => onSettings("backup"))}
          {desktop ? null : (
            <>
              <div className="my-1 border-t border-border" />
              {item(<LogOut strokeWidth={1.75} />, "Sign out", onSignOut)}
            </>
          )}
        </PopoverContent>
      </Popover>
      {mini ? null : <Connection connected={connected} onModels={() => onSettings("models")} />}
    </div>
  );
}

function Connection({ connected, onModels }: { connected: boolean; onModels: () => void }) {
  const [shown, setShown] = useState(connected);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // A short break is not worth telling.
  useEffect(() => {
    clearTimeout(timer.current);
    if (connected) setShown(true);
    else timer.current = setTimeout(() => setShown(false), 1500);
    return () => clearTimeout(timer.current);
  }, [connected]);
  return (
    <Button
      variant="ghost"
      size="lg"
      className="min-w-0 flex-1 justify-start gap-2.5 rounded-xl bg-secondary px-3 font-normal"
      onClick={onModels}
    >
      <span className={`size-2 rounded-full ${shown ? "bg-working-dot" : "bg-warning"}`} />
      <span role="status" className="truncate">
        {shown ? (onThisComputer ? "On this computer" : "On your server") : "Reconnecting…"}
      </span>
    </Button>
  );
}
