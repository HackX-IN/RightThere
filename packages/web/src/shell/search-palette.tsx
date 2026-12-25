// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Command as Cmdk } from "cmdk";
import {
  CornerDownLeft,
  type LucideIcon,
  Moon,
  Search,
  Settings,
  Sparkles,
  SquarePen,
  Sun,
  UserRoundPlus,
  Users,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { BotAvatar, GroupAvatar } from "../bots/avatar.tsx";
import { api, type Bot, type Thread } from "../lib/api.ts";
import { setPreference } from "../lib/preferences.ts";
import { rosterTime } from "../lib/time.ts";
import { SECTIONS, type SettingsSection, settingsPages } from "../settings/sections.ts";
import { MOD, SHIFT } from "../settings/shortcuts.tsx";
import { CommandDialog } from "../ui/command.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { describe, previewOf } from "./describe.ts";

const RECENT = 5;
const WAIT_MS = 180;

interface Props {
  bots: Bot[];
  threads: Thread[] | undefined;
  openId: string | null;
  onOpen: (id: string) => void;
  onNewChat: () => void;
  onCreateBot: () => void;
  onCreateGroup: () => void;
  onSettings: (section: SettingsSection) => void;
  onSkills: () => void;
}

/** Every typed word has to be there. The built-in filter also takes letters far apart. */
export function rank(_value: string, search: string, keywords: string[] = []): number {
  const [name = "", ...rest] = keywords.map((text) => text.toLowerCase());
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.every((word) => ` ${name}`.includes(` ${word}`)))
    return name.startsWith(words[0] ?? "") ? 1 : 0.9;
  if (words.every((word) => name.includes(word))) return 0.6;
  const all = [name, ...rest].join(" ");
  return words.every((word) => all.includes(word)) ? 0.3 : 0;
}

/** Finds chats, messages, actions and settings from the keyboard. */
export function SearchPalette({
  open,
  onOpenChange,
  ...props
}: Props & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Search"
      description="Type to find a chat, a message, an action or a setting."
      className="top-[12vh] rounded-2xl! sm:max-w-[600px]"
    >
      <Palette {...props} onDone={() => onOpenChange(false)} />
    </CommandDialog>
  );
}

function Palette({ bots, threads = [], openId, onDone, ...props }: Props & { onDone: () => void }) {
  const [query, setQuery] = useState("");
  const typed = query.trim();
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAsked(typed), WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const found = useQuery({
    queryKey: ["search", asked],
    queryFn: () => api.messages.search({ query: asked }),
    enabled: asked.length > 1,
    placeholderData: keepPreviousData,
  });
  const messages = typed.length > 1 ? (found.data ?? []) : [];
  // The list picks its first entry before the messages arrive, so without other results nothing is picked.
  const [picked, setPicked] = useState("");
  const firstMessage = messages[0]?.id;
  const list = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `picked` can name an entry that is gone, so every change looks at the list.
  useEffect(() => {
    if (firstMessage && !list.current?.querySelector('[aria-selected="true"]'))
      setPicked(`message ${firstMessage}`);
  }, [picked, typed, firstMessage]);
  const searching = typed.length > 1 && (found.isFetching || asked !== typed);

  const current = threads.find(({ id }) => id === openId);
  const partner = current?.kind === "direct" ? describe(current, bots).name : undefined;
  const dark = document.documentElement.dataset.theme === "dark";
  const run = (action: () => void) => () => {
    onDone();
    action();
  };
  const actions: { label: string; icon: LucideIcon; keys?: string[]; run: () => void }[] = [
    ...(partner
      ? [
          {
            label: `New chat with ${partner}`,
            icon: SquarePen,
            keys: [MOD, SHIFT, "O"],
            run: props.onNewChat,
          },
        ]
      : []),
    { label: "New bot", icon: UserRoundPlus, run: props.onCreateBot },
    { label: "New group chat", icon: Users, run: props.onCreateGroup },
    { label: "Skills", icon: Sparkles, run: props.onSkills },
    {
      label: dark ? "Switch to light" : "Switch to dark",
      icon: dark ? Sun : Moon,
      run: () => setPreference("theme", dark ? "light" : "dark"),
    },
    { label: "Settings", icon: Settings, keys: [MOD, ","], run: () => props.onSettings("general") },
  ];

  return (
    <Cmdk
      label="Search"
      loop
      filter={rank}
      value={picked}
      onValueChange={setPicked}
      className="flex max-h-[min(34rem,76vh)] flex-col overflow-hidden"
    >
      <div className="flex h-14 shrink-0 items-center gap-3 border-b-[0.5px] border-edge px-4.5">
        <Search aria-hidden="true" className="size-[18px] shrink-0 text-ink-secondary" />
        <Cmdk.Input
          value={query}
          onValueChange={setQuery}
          placeholder="Search chats, messages and settings"
          className="h-full min-w-0 flex-1 bg-transparent text-body-lg text-ink outline-none placeholder:text-ink-tertiary"
        />
        {searching ? <Spinner className="size-4 text-ink-tertiary" /> : null}
      </div>
      <Cmdk.List
        ref={list}
        className="min-h-0 flex-1 scroll-py-2 overflow-y-auto overscroll-contain p-2 outline-none"
      >
        <Group heading={typed ? "Chats" : "Recent chats"}>
          {(typed ? threads : threads.slice(0, RECENT)).map((thread) => {
            const { name, look, looks } = describe(thread, bots);
            // Several chats with one bot differ only by what they are about.
            const [title, more] =
              name === thread.title || thread.title === "New chat"
                ? [name, ""]
                : [thread.title, `${name} · `];
            return (
              <Row
                key={thread.id}
                value={thread.id}
                keywords={[name, thread.title]}
                onSelect={run(() => props.onOpen(thread.id))}
                icon={
                  look ? (
                    <BotAvatar look={look} size={32} />
                  ) : (
                    <GroupAvatar members={looks} size={32} />
                  )
                }
                title={title}
                about={`${more}${previewOf(thread)}`}
                end={<span className="text-label">{rosterTime(thread.updatedAt)}</span>}
              />
            );
          })}
        </Group>
        <Group heading="Actions">
          {actions.map(({ label, icon, keys, run: action }) => (
            <Row
              key={label}
              value={`action ${label}`}
              keywords={[label]}
              onSelect={run(action)}
              icon={<Tile icon={icon} />}
              title={label}
              end={
                keys ? (
                  <span aria-hidden="true" className="flex gap-1">
                    {keys.map((key) => (
                      <Key key={key}>{key}</Key>
                    ))}
                  </span>
                ) : null
              }
            />
          ))}
        </Group>
        {typed ? (
          <Group heading="Settings">
            {settingsPages.map(({ id, label, icon }) => (
              <Row
                key={id}
                value={`settings ${id}`}
                keywords={[label, "settings", SECTIONS[id].description ?? ""]}
                onSelect={run(() => props.onSettings(id))}
                icon={<Tile icon={icon} />}
                title={label}
                about={SECTIONS[id].description}
              />
            ))}
          </Group>
        ) : null}
        {messages.length > 0 ? (
          // The server found these already, so the filter of the list leaves them alone.
          <Group heading="Messages" forceMount>
            {messages.map((message) => {
              const thread = threads.find(({ id }) => id === message.threadId);
              if (!thread) return null;
              const { look, looks } = describe(thread, bots);
              return (
                <Row
                  key={message.id}
                  forceMount
                  value={`message ${message.id}`}
                  onSelect={run(() => props.onOpen(thread.id))}
                  icon={
                    look ? (
                      <BotAvatar look={look} size={32} />
                    ) : (
                      <GroupAvatar members={looks} size={32} />
                    )
                  }
                  title={message.author === "owner" ? "You" : message.authorName}
                  about={<Marked text={message.excerpt} query={asked} />}
                  end={<span className="text-label">{rosterTime(message.createdAt)}</span>}
                />
              );
            })}
          </Group>
        ) : searching ? null : (
          <Cmdk.Empty className="grid justify-items-center gap-1 px-6 py-14 text-center">
            <Search aria-hidden="true" className="mb-2 size-7 text-ink-tertiary" />
            <span className="text-body font-medium text-ink">
              {found.isError ? "Could not search your messages" : "Nothing found"}
            </span>
            <span className="max-w-full truncate text-body-sm text-ink-secondary">
              {found.isError
                ? "RightThere's server did not answer."
                : `No chat, message or setting has “${typed}”.`}
            </span>
          </Cmdk.Empty>
        )}
      </Cmdk.List>
      <div
        aria-hidden="true"
        className="flex h-10 shrink-0 items-center gap-4 border-t-[0.5px] border-edge px-4 text-label text-ink-secondary max-sm:hidden"
      >
        <span className="flex items-center gap-1.5">
          <Key>↑</Key>
          <Key>↓</Key> Move
        </span>
        <span className="flex items-center gap-1.5">
          <Key>
            <CornerDownLeft className="size-3" />
          </Key>{" "}
          Open
        </span>
        <span className="ms-auto flex items-center gap-1.5">
          <Key>Esc</Key> Close
        </span>
      </div>
    </Cmdk>
  );
}

function Group({ className = "", ...props }: React.ComponentProps<typeof Cmdk.Group>) {
  return (
    <Cmdk.Group
      className={`pb-1.5 **:[[cmdk-group-heading]]:px-2.5 **:[[cmdk-group-heading]]:pt-2 **:[[cmdk-group-heading]]:pb-1.5 **:[[cmdk-group-heading]]:text-label **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-ink-tertiary ${className}`}
      {...props}
    />
  );
}

function Row({
  icon,
  title,
  about,
  end,
  ...props
}: Omit<React.ComponentProps<typeof Cmdk.Item>, "title" | "about"> & {
  icon: ReactNode;
  title: string;
  about?: ReactNode;
  end?: ReactNode;
}) {
  return (
    <Cmdk.Item
      className="group/row flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2.5 py-1.5 outline-none select-none data-[selected=true]:bg-ink/[0.07]"
      {...props}
    >
      <span className="grid size-8 shrink-0 place-items-center">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-ink" dir="auto">
          {title}
        </span>
        {about ? (
          <span className="block truncate text-body-sm text-ink-secondary" dir="auto">
            {about}
          </span>
        ) : null}
      </span>
      {end ? <span className="shrink-0 text-ink-secondary">{end}</span> : null}
    </Cmdk.Item>
  );
}

function Tile({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="grid size-8 place-items-center rounded-[10px] bg-ink/[0.06] text-ink-secondary transition-colors duration-100 group-data-[selected=true]/row:bg-ink/[0.09] group-data-[selected=true]/row:text-ink">
      <Icon aria-hidden="true" className="size-4" />
    </span>
  );
}

function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="grid h-5 min-w-5 place-items-center rounded-[5px] border-[0.5px] border-ink/10 bg-ink/[0.06] px-1 font-sans text-label text-ink-secondary">
      {children}
    </kbd>
  );
}

/** The found words stand out in the text around them. */
function Marked({ text, query }: { text: string; query: string }) {
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-[3px] bg-blue/20 text-ink">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}
