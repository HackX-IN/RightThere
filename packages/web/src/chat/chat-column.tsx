// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, Menu } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BotAvatar, chatColors, GroupAvatar, readLook } from "../bots/avatar.tsx";
import {
  type Artifact,
  api,
  type Bot,
  type Message,
  type Thread,
  useArtifacts,
  useSave,
} from "../lib/api.ts";
import { needsSeparator, separatorTime } from "../lib/time.ts";
import { moodOf } from "../shell/sidebar.tsx";
import { Button } from "../ui/button.tsx";
import { SectionHeading } from "../ui/section-heading.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { Composer } from "./composer.tsx";
import { MessageView } from "./message-view.tsx";

const CONTENT_PADDING = "px-4 md:px-[max(1.75rem,calc((100%_-_60rem)/2))]";

interface Props {
  thread: Thread | undefined;
  members: Bot[];
  bots: Bot[];
  loading: boolean;
  connected: boolean;
  panelOpen: boolean;
  drawerOpen: boolean;
  onOpenDrawer: () => void;
  onTogglePanel: () => void;
  onOpenModels: () => void;
  onOpenSkills: () => void;
}

export function ChatColumn(props: Props) {
  const { thread, members, connected } = props;
  const looks = members.map((bot) => readLook(bot.avatar, bot.id));
  const [first] = looks;
  const mood = thread ? moodOf(thread, connected) : "idle";
  return (
    <main
      inert={props.drawerOpen}
      className="title-gap relative isolate flex min-w-0 flex-1 flex-col bg-background"
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          aria-hidden="true"
          className="header-fade pointer-events-none absolute inset-x-0 top-0 z-[5] h-(--chat-top-clearance)"
        />
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 grid grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-2 px-3 pt-2 pb-3 md:px-[22px] [&_button]:pointer-events-auto">
          <div>
            <Button
              variant="floating"
              size="icon-lg"
              aria-label="Open navigation"
              onClick={props.onOpenDrawer}
              className="md:hidden"
            >
              <Menu strokeWidth={1.75} className="size-4" />
            </Button>
          </div>
          {thread && first ? (
            <Button
              variant="floating"
              size="lg"
              aria-expanded={props.panelOpen}
              aria-label={`${thread.kind === "group" ? "Group" : "Bot"} details`}
              onClick={props.onTogglePanel}
              className="min-w-0 gap-2 ps-1.5 pe-3.5"
            >
              {thread.kind === "group" ? (
                <GroupAvatar members={looks} size={26} mood={mood} />
              ) : (
                <BotAvatar look={first} size={26} mood={mood} />
              )}
              <span className="block truncate text-body-lg font-medium text-foreground" dir="auto">
                {thread.kind === "group" ? thread.title : members[0]?.name}
              </span>
            </Button>
          ) : (
            <div />
          )}
          <div />
        </div>
        {thread ? (
          <Transcript {...props} thread={thread} />
        ) : (
          <div className="grid flex-1 place-items-center p-6 text-center text-body text-muted-foreground">
            {props.loading ? <Spinner className="size-5" /> : "Choose a chat, or start one with +."}
          </div>
        )}
      </div>
      {thread ? (
        <Composer
          thread={thread}
          members={members}
          connected={connected}
          onOpenSkills={props.onOpenSkills}
        />
      ) : null}
    </main>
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
  const anchor = useRef<number>(undefined);
  const [atEnd, setAtEnd] = useState(true);
  const toEnd = useCallback((behavior: ScrollBehavior) => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior });
  }, []);
  // Follows new text only while the owner is reading the end.
  useEffect(() => {
    if (!content.current) return;
    const observer = new ResizeObserver(() => following.current && toEnd("instant"));
    observer.observe(content.current);
    return () => observer.disconnect();
  }, [toEnd]);
  const firstId = messages[0]?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when older messages were added above.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && anchor.current !== undefined) box.scrollTop = box.scrollHeight - anchor.current;
    anchor.current = undefined;
  }, [firstId]);

  return (
    <>
      <div
        ref={scroller}
        style={
          thread.kind === "direct" && members[0]
            ? chatColors(readLook(members[0].avatar, members[0].id))
            : undefined
        }
        onScroll={({ currentTarget: box }) => {
          const end = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
          following.current = end;
          setAtEnd(end);
        }}
        className="thin-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto scroll-pt-(--chat-top-clearance) scroll-pb-7"
      >
        <div
          ref={content}
          role="log"
          aria-label="Messages"
          className={`flex min-h-full flex-col gap-2 pt-(--chat-top-clearance) pb-12 md:pb-13 ${CONTENT_PADDING}`}
        >
          {hasMore ? (
            <Button
              variant="outline"
              size="sm"
              className="self-center text-muted-foreground"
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
              <Spinner className="size-5 text-muted-foreground" />
            </div>
          ) : null}
          {recent.isError && messages.length === 0 ? (
            <div className="grid flex-1 place-items-center text-center">
              <div role="alert" className="text-body text-muted-foreground">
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
          {messages.map((message, index) => {
            const previous = messages[index - 1];
            const separate = needsSeparator(previous?.createdAt, message.createdAt);
            return (
              <div key={message.id} className="contents">
                {separate ? (
                  <SectionHeading
                    variant="label"
                    className="mt-5 select-none text-center font-normal"
                  >
                    {separatorTime(message.createdAt)}
                  </SectionHeading>
                ) : null}
                <MessageView
                  message={message}
                  bot={bots.find(({ id }) => id === message.botId)}
                  named={
                    thread.kind === "group" &&
                    message.author === "bot" &&
                    (separate ||
                      previous?.author !== "bot" ||
                      previous.authorName !== message.authorName)
                  }
                  artifacts={byMessage.get(message.id)}
                  latest={index === messages.length - 1}
                  onOpenModels={onOpenModels}
                />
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
        className={`absolute bottom-11 left-1/2 z-20 -translate-x-1/2 shadow-md transition-[opacity,transform,background-color] duration-200 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none ${atEnd ? "pointer-events-none translate-y-2 opacity-0" : "translate-y-0 opacity-100"}`}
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
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
      {thread.kind === "group" ? (
        <GroupAvatar members={looks} size={96} mood={mood} />
      ) : first ? (
        <BotAvatar look={first} size={96} mood={mood} />
      ) : null}
      <div>
        <h2 className="text-heading2 font-medium">
          {thread.kind === "group" ? thread.title : members[0]?.name}
        </h2>
        <p className="mt-1 text-body text-muted-foreground">
          {thread.kind === "group"
            ? "Mention a bot with @ to ask it directly."
            : "Right there. What do you need?"}
        </p>
      </div>
    </div>
  );
}
