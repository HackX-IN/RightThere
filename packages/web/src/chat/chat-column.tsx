// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ChevronDown,
  Lightbulb,
  ListChecks,
  Menu,
  MessageSquare,
  PanelRight,
  PenLine,
  Phone,
  Search,
  SquarePen,
} from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { BotAvatar, chatColors, GroupAvatar, readLook } from "../bots/avatar.tsx";
import { ModelMenu } from "../bots/model-menu.tsx";
import { startersFor } from "../bots/ready-bots.ts";
import {
  type Artifact,
  api,
  type Bot,
  type Message,
  type Thread,
  useArtifacts,
  useSave,
} from "../lib/api.ts";
import { usePreference } from "../lib/preferences.ts";
import { needsSeparator, separatorTime } from "../lib/time.ts";
import { moodOf } from "../shell/sidebar.tsx";
import { WindowButtons } from "../shell/window-buttons.tsx";
import { Button } from "../ui/button.tsx";
import { IconTooltip } from "../ui/icon-tooltip.tsx";
import { Loader } from "../ui/loader.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { byCall, CallCard } from "./call-card.tsx";
import { Composer } from "./composer.tsx";
import { MessageView } from "./message-view.tsx";

const PHONE = "(max-width: 40rem)";
const usePhone = () =>
  useSyncExternalStore(
    (changed) => {
      const query = matchMedia(PHONE);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => matchMedia(PHONE).matches,
  );

export const COLUMN = "mx-auto w-full max-w-[45rem] max-[52rem]:max-w-none";

interface Props {
  thread: Thread | undefined;
  members: Bot[];
  bots: Bot[];
  loading: boolean;
  connected: boolean;
  panelOpen: boolean;
  drawerOpen: boolean;
  /** A panel is open. On a phone it lies over the chat. */
  covered: boolean;
  onOpenDrawer: () => void;
  onTogglePanel: () => void;
  workOpen: boolean;
  /** A tool runs right now. */
  working: boolean;
  onToggleWork: () => void;
  onOpenModels: () => void;
  onOpenMemory: () => void;
  onOpenSkills: () => void;
  onOpenTools: () => void;
  onNewChat: () => void;
  onCall: () => void;
  /** What goes on elsewhere, such as a call, right above the text box. */
  live: ReactNode;
}

export function ChatColumn(props: Props) {
  const { thread, members, connected } = props;
  const looks = members.map((bot) => readLook(bot.avatar, bot.id));
  const [first] = looks;
  const [bot] = members;
  const fill = useRef<((text: string) => void) | null>(null);
  const phone = usePhone();
  const calls = usePreference("calls");
  // A chat without a word yet has its text box in the middle, with ideas below.
  const welcome = thread?.kind === "direct" && !thread.last;
  const mood = thread ? moodOf(thread, connected) : "idle";
  const direct = thread?.kind === "direct";
  const tint = direct && first ? chatColors(first) : undefined;
  return (
    <main
      inert={props.drawerOpen || (props.covered && phone)}
      style={tint}
      className="relative isolate flex min-w-0 flex-1 flex-col bg-app"
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          aria-hidden="true"
          className="header-fade pointer-events-none absolute inset-x-0 top-0 z-[5] h-(--chat-top-clearance)"
        />
        <header className="drag absolute inset-x-0 top-0 z-10 grid h-[60px] grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-2 px-4">
          {/* The button that folds the chat list hangs over this corner and must get its clicks. */}
          <span
            aria-hidden="true"
            className="no-drag pointer-events-none absolute inset-y-0 start-0 w-8"
          />
          <div className="flex items-center gap-3 md:hidden">
            <WindowButtons />
            <Button
              variant="floating"
              size="icon-lg"
              aria-label="Open navigation"
              onClick={props.onOpenDrawer}
            >
              <Menu />
            </Button>
          </div>
          <div className="hidden md:block" />
          {thread && first ? (
            <Button
              variant="floating"
              aria-expanded={props.panelOpen}
              aria-label={`${thread.kind === "group" ? "Group" : "Bot"} details`}
              onClick={props.onTogglePanel}
              className="h-[39px] min-w-0 gap-2 ps-[3.5px] pe-3"
            >
              {thread.kind === "group" ? (
                <GroupAvatar members={looks} size={32} mood={mood} />
              ) : (
                <BotAvatar look={first} size={32} mood={mood} />
              )}
              <span className="block truncate text-body font-medium text-ink" dir="auto">
                {thread.kind === "group" ? thread.title : bot?.name}
              </span>
              <ChevronDown className="size-3.5 text-ink-tertiary" />
            </Button>
          ) : (
            <div />
          )}
          <div className="flex items-center justify-end gap-1.5">
            {thread ? (
              <IconTooltip label="Browser and live work" side="bottom">
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="relative"
                  aria-label={props.working ? "Live work, a tool is running" : "Live work"}
                  aria-expanded={props.workOpen}
                  onClick={props.onToggleWork}
                >
                  <PanelRight />
                  {props.working ? (
                    <span
                      aria-hidden="true"
                      className="absolute end-1.5 top-1.5 size-2 animate-pulse rounded-full bg-blue"
                    />
                  ) : null}
                </Button>
              </IconTooltip>
            ) : null}
            {direct && bot ? (
              <>
                {calls === "on" ? (
                  <IconTooltip label="Call" side="bottom">
                    <Button
                      variant="ghost"
                      size="icon-lg"
                      aria-label={`Call ${bot.name}`}
                      onClick={props.onCall}
                    >
                      <Phone />
                    </Button>
                  </IconTooltip>
                ) : null}
                <ModelMenu bot={bot} />
                <IconTooltip label="New chat" side="bottom">
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    aria-label={`New chat with ${bot.name}`}
                    onClick={props.onNewChat}
                  >
                    <SquarePen />
                  </Button>
                </IconTooltip>
              </>
            ) : null}
          </div>
        </header>
        {thread ? (
          <Transcript {...props} thread={thread} />
        ) : (
          <div className="grid flex-1 place-items-center p-6 text-center text-body text-ink-secondary">
            {props.loading ? (
              <Spinner className="size-5" />
            ) : (
              <EmptyState
                look={{ kind: "bunny", color: "#ff5f9e" }}
                icon={MessageSquare}
                title="No chat is open"
              >
                Choose one on the left, or start one with +.
              </EmptyState>
            )}
          </div>
        )}
      </div>
      {props.live ? (
        <div className={`flex flex-col gap-2 px-4 pb-2 ${COLUMN}`}>{props.live}</div>
      ) : null}
      {thread ? (
        <Composer
          fill={fill}
          thread={thread}
          members={members}
          connected={connected}
          onOpenSkills={props.onOpenSkills}
          onOpenTools={props.onOpenTools}
        />
      ) : null}
      {welcome && bot ? <Starters bot={bot} fill={fill} /> : null}
    </main>
  );
}

const STARTER_ICONS = [Search, PenLine, ListChecks, Lightbulb];

function Starters({ bot, fill }: { bot: Bot; fill: RefObject<((text: string) => void) | null> }) {
  return (
    <div className={`@container min-h-0 flex-1 animate-rise overflow-y-auto px-4 pb-4 ${COLUMN}`}>
      <ul aria-label="Ideas" className="grid grid-cols-1 gap-2 @md:grid-cols-2">
        {startersFor(bot.role).map(({ title, hint, text }, index) => {
          const Icon = STARTER_ICONS[index] ?? Lightbulb;
          return (
            <li key={title} className="contents">
              <button
                type="button"
                onClick={() => fill.current?.(text)}
                className="press group/starter flex min-w-0 items-center gap-3 rounded-xl bg-ink/[0.04] px-3.5 py-2.5 text-start outline-none hover:bg-ink/[0.07] focus-visible:outline-2 focus-visible:outline-focus"
              >
                <Icon aria-hidden="true" className="size-4 shrink-0 text-ink-tertiary" />
                <span className="min-w-0">
                  <span className="block truncate text-body font-medium text-ink-secondary group-hover/starter:text-ink">
                    {title}
                  </span>
                  <span className="block truncate text-label text-ink-tertiary">{hint}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function useMessages(threadId: string) {
  const recent = useQuery({
    queryKey: ["messages", threadId],
    queryFn: () => api.messages.list({ threadId }),
  });
  const [older, setOlder] = useState<{ messages: Message[]; hasMore: boolean }>();
  const page = recent.data;
  const firstId = older?.messages[0]?.id ?? page?.messages[0]?.id;
  const loadOlder = useSave(async () => {
    if (!firstId) return;
    const next = await api.messages.list({ threadId, before: firstId });
    setOlder((known) => ({
      messages: [...next.messages, ...(known?.messages ?? [])],
      hasMore: next.hasMore,
    }));
  });
  // The newest page moves on as messages arrive. What drops out of it is kept here.
  const known = useRef(new Map<number, Message>());
  const messages = useMemo(() => {
    for (const message of [...(older?.messages ?? []), ...(page?.messages ?? [])]) {
      known.current.set(message.id, message);
    }
    return [...known.current.values()].sort((a, b) => a.id - b.id);
  }, [older, page]);
  return { recent, messages, hasMore: older?.hasMore ?? page?.hasMore ?? false, loadOlder };
}

function Transcript({
  thread,
  members,
  bots,
  connected,
  onOpenModels,
  onOpenMemory,
}: Props & { thread: Thread }) {
  const { recent, messages, hasMore, loadOlder } = useMessages(thread.id);
  const artifacts = useArtifacts(thread.id);
  const byMessage = useMemo(() => {
    const map = new Map<number, Artifact[]>();
    for (const artifact of artifacts.data ?? []) {
      map.set(artifact.messageId, [...(map.get(artifact.messageId) ?? []), artifact]);
    }
    return map;
  }, [artifacts.data]);

  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  const anchor = useRef<number>(undefined);
  const [atEnd, setAtEnd] = useState(true);
  const toEnd = useCallback((behavior: ScrollBehavior) => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior });
  }, []);
  // Follows new text only while the owner is reading the end.
  useEffect(() => {
    if (!content.current || !scroller.current) return;
    const observer = new ResizeObserver(() => following.current && toEnd("instant"));
    observer.observe(content.current);
    // It gets smaller when the message box grows, for example by a photo.
    observer.observe(scroller.current);
    return () => observer.disconnect();
  }, [toEnd]);
  // Whoever writes something wants to see it and its answer, wherever they were reading.
  const ownId = messages.findLast(({ author, via }) => author === "owner" && via === "app")?.id;
  const knownOwn = useRef(ownId);
  useLayoutEffect(() => {
    if (ownId === knownOwn.current) return;
    knownOwn.current = ownId;
    following.current = true;
    setAtEnd(true);
    toEnd("instant");
  }, [ownId, toEnd]);
  const firstId = messages[0]?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when older messages were added above.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && anchor.current !== undefined) box.scrollTop = box.scrollHeight - anchor.current;
    anchor.current = undefined;
  }, [firstId]);

  const lastOwn = messages.findLast(({ author }) => author === "owner")?.id;
  return (
    <>
      <div
        ref={scroller}
        onScroll={({ currentTarget: box }) => {
          const end = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
          // Something that grew, such as a photo that loaded, is no wish to stop following.
          if (end) following.current = true;
          else if (box.scrollTop < lastTop.current) following.current = false;
          lastTop.current = box.scrollTop;
          setAtEnd(end || following.current);
        }}
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto scroll-pt-(--chat-top-clearance) scroll-pb-7"
      >
        <div
          ref={content}
          role="log"
          aria-label="Messages"
          className={`flex min-h-full flex-col px-4 pt-(--chat-top-clearance) pb-8 ${COLUMN}`}
        >
          {hasMore ? (
            <Button
              variant="outline"
              size="sm"
              className="self-center text-ink-secondary"
              disabled={loadOlder.isPending}
              onClick={() => {
                const box = scroller.current;
                if (box) anchor.current = box.scrollHeight - box.scrollTop;
                loadOlder.mutate(undefined);
              }}
            >
              {loadOlder.isPending ? <Spinner /> : null}
              Load earlier messages
            </Button>
          ) : null}
          {recent.isPending ? (
            <div className="grid flex-1 place-items-center">
              <Loader />
            </div>
          ) : null}
          {recent.isError && messages.length === 0 ? (
            <div className="grid flex-1 place-items-center text-center">
              <div role="alert" className="text-body text-ink-secondary">
                Could not load this chat.
                <Button
                  variant="outline"
                  size="sm"
                  className="mx-auto mt-3 flex"
                  onClick={() => void recent.refetch()}
                >
                  Try again
                </Button>
              </div>
            </div>
          ) : null}
          {recent.isSuccess && messages.length === 0 ? (
            <Empty thread={thread} members={members} connected={connected} />
          ) : null}
          {byCall(messages).map((group, index, groups) => {
            const [message] = group;
            if (!message) return null;
            const previous = groups[index - 1]?.at(-1);
            const next = groups[index + 1]?.[0];
            const separate = needsSeparator(previous?.createdAt, message.createdAt);
            // A call is a block of its own, so nobody's row goes on across it.
            const speaker = ({ author, authorName, via }: Message) =>
              `${author} ${authorName} ${via === "call"}`;
            const first = separate || !previous || speaker(previous) !== speaker(message);
            const last =
              !next ||
              speaker(next) !== speaker(message) ||
              needsSeparator(message.createdAt, next.createdAt);
            return (
              <div key={message.id} className="contents">
                {separate ? (
                  <p className="pt-5 pb-1 text-center text-label font-medium text-ink-secondary select-none">
                    {separatorTime(message.createdAt)}
                  </p>
                ) : null}
                {message.via === "call" ? (
                  <CallCard messages={group} />
                ) : (
                  <MessageView
                    message={message}
                    bot={bots.find(({ id }) => id === message.botId)}
                    named={thread.kind === "group" && message.author === "bot" && first}
                    first={first}
                    last={last}
                    artifacts={byMessage.get(message.id)}
                    latest={index === groups.length - 1}
                    editable={message.id === lastOwn}
                    onOpenModels={onOpenModels}
                    onOpenMemory={onOpenMemory}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
      <Button
        variant="floating"
        size="icon-lg"
        aria-label="Jump to latest"
        aria-hidden={atEnd}
        tabIndex={atEnd ? -1 : 0}
        onClick={() => toEnd("smooth")}
        className={`absolute bottom-3 left-1/2 z-20 -translate-x-1/2 shadow-md transition-[opacity,transform,background-color] duration-200 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none ${atEnd ? "pointer-events-none translate-y-2 opacity-0" : "translate-y-0 opacity-100"}`}
      >
        <ArrowDown strokeWidth={1.8} className="size-[17px]" />
      </Button>
    </>
  );
}

function Empty({
  thread,
  members,
  connected,
}: {
  thread: Thread;
  members: Bot[];
  connected: boolean;
}) {
  const looks = members.map((bot) => readLook(bot.avatar, bot.id));
  const [first] = looks;
  const mood = moodOf(thread, connected);
  if (thread.kind === "direct" && first) {
    return (
      <div className="flex flex-1 animate-rise flex-col items-center justify-end gap-3 text-center">
        <BotAvatar look={first} size={64} mood={mood} />
        <h2 className="mt-1 text-[28px] leading-[34px] font-semibold tracking-[-0.01em] text-balance">
          Right there. What do you need?
        </h2>
        <p className="text-body text-pretty text-ink-secondary">
          Write to {members[0]?.name}, or start with one of these.
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-1 animate-rise flex-col items-center justify-center gap-4 text-center">
      <GroupAvatar members={looks} size={96} mood={mood} />
      <div>
        <h2 className="text-heading2 font-medium">{thread.title}</h2>
        <p className="mt-1 text-body text-ink-secondary">
          Mention a bot with @ to ask it directly.
        </p>
      </div>
    </div>
  );
}
