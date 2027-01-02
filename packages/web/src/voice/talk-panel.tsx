import { useQuery } from "@tanstack/react-query";
import { ArrowUp, Check, MicOff, Square, X } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { BotAvatar, chatColors, GroupAvatar, type Mood, readLook } from "../bots/avatar.tsx";
import { deed as deedOf } from "../chat/actions.tsx";
import { api, queryClient, useBots, useThreads, useVoice } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";
import { preference, usePreference } from "../lib/preferences.ts";
import { Button } from "../ui/button.tsx";
import { Talk, type TalkState } from "./talk.ts";
import { endsShortcut, keysOf, Presses, shortcutOf } from "./talk-key.ts";
import { talkParts } from "./talk-parts.ts";
import "./talk.css";

/** Room for the shadow and the glow, inside the window of the desktop app. */
const MARGIN = 20;
/** The bot ducks away before the panel is gone. As long as `talk-leave` in talk.css. */
const LEAVE_MS = 180;
const NO_MODEL = "Your voice needs the speech model first. Get it in Settings, Voice.";

/** Talking with one chat, by keys that `keys` names. The panel is there only while somebody talks. */
function useTalk(keys: string, chat: string | undefined) {
  const current = useRef(chat);
  current.current = chat;
  const talk = useMemo(() => new Talk(talkParts(() => current.current)), []);
  const presses = useMemo(() => new Presses(), []);
  const state = useSyncExternalStore(talk.subscribe, talk.state);
  const hearing = useVoice().data?.hearing;
  const isMissing = useRef(false);
  isMissing.current = hearing !== undefined && !hearing.ready;
  const press = useRef(() => {});
  press.current = () => {
    if (isMissing.current) {
      void queryClient.invalidateQueries({ queryKey: ["voice"] });
      return talk.tell(NO_MODEL);
    }
    talk.press();
  };
  useEffect(() => () => talk.cancel(), [talk]);

  useEffect(() => {
    if (!keys) return;
    const release = (event: KeyboardEvent) => {
      if (!endsShortcut(keys, event)) return;
      presses.released(performance.now());
      if (talk.state().at === "listening") talk.release();
    };
    const act = (event: KeyboardEvent) => {
      const { at } = talk.state();
      const isOpen = at !== "idle" && at !== "thinking" && at !== "doing" && at !== "over";
      if (isOpen && event.key === "Escape") talk.cancel();
      else if (at === "approved" && event.key === "Enter") talk.sendNow();
      else return;
      // Esc and Enter mean something in the chat too.
      event.preventDefault();
      event.stopPropagation();
    };
    addEventListener("keyup", release, true);
    addEventListener("keydown", act, true);
    return () => {
      removeEventListener("keyup", release, true);
      removeEventListener("keydown", act, true);
    };
  }, [keys, talk, presses]);
  return { talk, state, press, presses };
}

/** Keeps what was on the panel until it has left the screen. */
function useLeaving(state: TalkState): { shown: TalkState; isLeaving: boolean } {
  const [last, setLast] = useState(state);
  const isIdle = state.at === "idle";
  if (!isIdle && last !== state) setLast(state);
  useEffect(() => {
    if (!isIdle) return;
    const timer = setTimeout(() => setLast({ at: "idle" }), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [isIdle]);
  return { shown: isIdle ? last : state, isLeaving: isIdle && last.at !== "idle" };
}

/** In a browser: the keys work while this page has the keyboard. */
export function PageTalk({ chat }: { chat: string | undefined }) {
  const keys = usePreference("talk-keys");
  const { talk, state, press } = useTalk(keys, chat);
  useEffect(() => {
    if (!keys) return;
    const down = (event: KeyboardEvent) => {
      if (shortcutOf(event) !== keys) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) press.current();
    };
    addEventListener("keydown", down, true);
    return () => removeEventListener("keydown", down, true);
  }, [keys, press]);
  const { shown, isLeaving } = useLeaving(state);
  if (shown.at === "idle") return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-60 flex justify-center px-4">
      <Panel talk={talk} state={shown} isLeaving={isLeaving} keys={keys} chat={chat} />
    </div>
  );
}

/** In the desktop app: the small window that the keys open from any program. */
export function WindowTalk() {
  const threads = useThreads();
  const [keys, setKeys] = useState("");
  const [chat, setChat] = useState<string>();
  const { talk, state, press, presses } = useTalk(keys, chat);
  const { shown, isLeaving } = useLeaving(state);
  const isGone = shown.at === "idle";
  const isAsked =
    isLeaving ||
    (state.at === "listening" && state.open) ||
    state.at === "thinking" ||
    state.at === "asking" ||
    state.at === "doing";

  const list = useRef(threads.data);
  list.current = threads.data;
  useEffect(() => {
    desktop?.onTalk?.((held) => {
      if (!presses.isNew(performance.now())) return;
      setKeys(held);
      // The main window says which chat is open. Without one it is the newest.
      const open = preference("talk-chat");
      const known = list.current?.some(({ id }) => id === open);
      setChat(known ? open : (list.current?.[0]?.id ?? open) || undefined);
      void queryClient.invalidateQueries({ queryKey: ["threads"] });
      void queryClient.invalidateQueries({ queryKey: ["bots"] });
      press.current();
    });
  }, [press, presses]);

  // Whatever the owner was typing in gets the keyboard back once nothing can be cancelled any more.
  useEffect(() => {
    if (isAsked) void desktop?.talkWindow?.("back");
  }, [isAsked]);
  useEffect(() => {
    if (isGone) void desktop?.talkWindow?.(0);
  }, [isGone]);

  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const sizes = new ResizeObserver(([entry]) => {
      const height = entry?.target.getBoundingClientRect().height ?? 0;
      if (height > 0) void desktop?.talkWindow?.(Math.min(600, Math.ceil(height)));
    });
    if (!isGone) sizes.observe(box.current);
    return () => sizes.disconnect();
  }, [isGone]);
  return (
    <div
      className="fixed inset-x-0 top-0 flex justify-center"
      ref={box}
      style={{ padding: MARGIN }}
    >
      {isGone ? null : (
        <Panel
          talk={talk}
          state={shown}
          isLeaving={isLeaving}
          keys={keys}
          chat={chat}
          onOpen={() => void desktop?.window("show")}
        />
      )}
    </div>
  );
}

/** The step that a bot of this chat is on. This window hears of no events, so it asks. */
function useDeed(chat: string | undefined, isOn: boolean): string | undefined {
  const steps = useQuery({
    queryKey: ["work", chat ?? ""],
    queryFn: () => api.work.list({ threadId: chat ?? "" }),
    enabled: isOn && chat !== undefined,
    refetchInterval: 1_000,
  });
  const now = steps.data?.findLast(({ status }) => status === "running");
  if (!isOn || !now) return undefined;
  const words = deedOf(now.source, now.tool, now.input);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const MOODS: Partial<Record<TalkState["at"], Mood>> = {
  listening: "listening",
  writing: "thinking",
  thinking: "thinking",
  speaking: "speaking",
  asking: "speaking",
  doing: "writing",
};
const PEEK = 76;

/** The bot looks over a small pill. The pill becomes a card when there is something to read. */
function Panel({
  talk,
  state,
  isLeaving,
  keys,
  chat,
  onOpen,
}: {
  talk: Talk;
  state: TalkState;
  isLeaving: boolean;
  keys: string;
  chat: string | undefined;
  onOpen?: () => void;
}) {
  const bots = useBots().data;
  const thread = useThreads().data?.find(({ id }) => id === chat);
  const members = (thread?.botIds ?? []).flatMap((id) => bots?.find((bot) => bot.id === id) ?? []);
  const [bot] = members;
  const isPlain = usePreference("avatars") === "plain";
  const name = (members.length === 1 ? bot?.name : thread?.title) ?? "RightThere";
  const look = bot && readLook(bot);
  const mood = state.at === "over" && state.problem ? "sad" : (MOODS[state.at] ?? "idle");
  const deed = useDeed(chat, state.at === "thinking");
  const isGroup = members.length > 1;
  const face = isGroup ? (
    <GroupAvatar members={members.map((one) => readLook(one))} size={PEEK - 12} />
  ) : look ? (
    <BotAvatar look={look} size={look.art || isPlain ? PEEK - 12 : PEEK} mood={mood} />
  ) : null;
  const loud = state.at === "listening" ? (state.levels.at(-1) ?? 0) : 0;
  return (
    <section
      aria-label="Talk"
      data-at={state.at}
      data-leaving={isLeaving || undefined}
      className="talk pointer-events-auto text-ink"
      style={{ ...(look && chatColors(look)), "--loud": loud } as CSSProperties}
    >
      {face ? (
        <div className="talk-face" data-peeks={(!isGroup && !look?.art) || undefined}>
          {onOpen ? (
            <button type="button" aria-label={`Open the chat with ${name}`} onClick={onOpen}>
              {face}
            </button>
          ) : (
            face
          )}
        </div>
      ) : null}
      <div className="talk-card elevated shadow-composer" aria-live="polite">
        <div className="talk-now" key={state.at}>
          <Now talk={talk} state={state} keys={keys} name={name} deed={deed} onOpen={onOpen} />
        </div>
      </div>
    </section>
  );
}

const QUIET = "text-body-sm text-ink-secondary";
/** All of it has to be there to read, so it scrolls. */
const ACTION = "scroller max-h-40 overflow-y-auto text-body [overflow-wrap:anywhere]";
const WORDS = "line-clamp-4 text-body [overflow-wrap:anywhere]";

function Now({
  talk,
  state,
  keys,
  name,
  deed,
  onOpen,
}: {
  talk: Talk;
  state: TalkState;
  keys: string;
  name: string;
  /** What the bot does right now, in words. */
  deed: string | undefined;
  onOpen: (() => void) | undefined;
}) {
  const held = keysOf(keys).join(" ");
  const close = (
    <Round label="Close" isQuiet onClick={() => talk.cancel()}>
      <X />
    </Round>
  );
  const stop = (
    <Round label="Stop" onClick={() => void talk.stop()}>
      <Square className="size-2.5! fill-current" />
    </Round>
  );
  switch (state.at) {
    case "idle":
      return null;
    case "listening":
      return (
        <Pill
          end={
            state.open ? (
              <Round label="End the conversation" onClick={() => talk.cancel()}>
                <X />
              </Round>
            ) : (
              <Round label="Send what I said" onClick={() => talk.press()}>
                <ArrowUp />
              </Round>
            )
          }
        >
          Listening
          <span className="sr-only">
            {state.open
              ? `. Pause to send. Press ${held} to end.`
              : `. Let go to send, or press ${held} again.`}
          </span>
          <Bars levels={state.levels} />
        </Pill>
      );
    case "writing":
      return (
        <Pill end={close}>
          One moment
          <Dots />
        </Pill>
      );
    case "thinking":
      return (
        <Pill end={stop}>
          <span className="min-w-0 truncate">{deed ?? "Thinking"}</span>
          <Dots />
        </Pill>
      );
    case "over":
      return (
        <Pill end={close} role={state.problem ? "alert" : undefined}>
          {state.problem ? <MicOff aria-hidden="true" className="size-4 shrink-0" /> : null}
          <span className="min-w-0 text-pretty">{state.text}</span>
        </Pill>
      );
    case "ready":
      return (
        <Card title="You said">
          <p className={WORDS}>{state.text}</p>
          <div className="mt-2.5 flex items-center justify-end gap-2">
            <span className={`flex-1 ${QUIET}`}>
              Thinking
              <Dots />
            </span>
            <Button variant="secondary" size="sm" onClick={() => talk.cancel()}>
              Cancel
            </Button>
          </div>
        </Card>
      );
    case "speaking":
      return (
        <Card
          title={name}
          end={
            <>
              {stop}
              {close}
            </>
          }
        >
          <p className={WORDS}>{state.said}</p>
          <p className={`mt-1 ${QUIET}`}>
            {state.canInterrupt
              ? "Speak to cut it short, or say stop."
              : `Press ${held} to cut it short.`}
          </p>
        </Card>
      );
    case "asking":
      return (
        <Card title={`${name} asks`} end={close}>
          <p className={ACTION}>{state.say}</p>
          <div className="mt-1.5 flex items-end gap-2">
            <p className={`flex-1 ${state.isRead ? "text-body-sm" : QUIET}`}>
              {state.isRead
                ? `${state.open ? "Say" : `Hold ${held} and say`} ${state.answers.map((one) => `“${one}”`).join(" or ")}. Say “no” to decline.`
                : "Listen to all of it first."}
            </p>
            {onOpen ? (
              <Button variant="secondary" size="sm" onClick={onOpen}>
                Open chat
              </Button>
            ) : null}
          </div>
        </Card>
      );
    case "approved":
      return (
        <Card
          title={
            <span className="flex items-center gap-1.5">
              <Check aria-hidden="true" className="size-4 shrink-0 text-success" />
              You approved this by voice
            </span>
          }
        >
          <p className={ACTION}>{state.say}</p>
          <div className="mt-2.5 flex items-center justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => talk.cancel()}>
              Take it back
            </Button>
            <Button size="sm" onClick={() => talk.sendNow()}>
              Do it now
            </Button>
          </div>
        </Card>
      );
    case "doing":
      return (
        <Card title="Doing it" end={close}>
          <p className={ACTION}>{state.say}</p>
        </Card>
      );
  }
}

function Pill({
  end,
  role,
  children,
}: {
  end: ReactNode;
  role?: "alert" | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-11 items-center gap-2.5 py-2 ps-4.5 pe-2">
      <div role={role} className="flex min-w-0 items-center gap-2.5 text-body font-medium">
        {children}
      </div>
      {end}
    </div>
  );
}

function Card({
  title,
  end,
  children,
}: {
  title: ReactNode;
  end?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="w-[min(25rem,calc(100vw-2.5rem))] p-3.5 pt-3">
      <div className="mb-1 flex min-h-7 items-center gap-1.5">
        <p className="min-w-0 flex-1 truncate text-body-sm font-medium">{title}</p>
        {end}
      </div>
      {children}
    </div>
  );
}

function Round({
  label,
  isQuiet,
  onClick,
  children,
}: {
  label: string;
  isQuiet?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant={isQuiet ? "ghost" : "default"}
      size="icon-sm"
      className="shrink-0 rounded-full"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

const Dots = () => (
  <span aria-hidden="true" className="talk-dots">
    <i />
    <i />
    <i />
  </span>
);

const BARS = 7;

/** How loud the owner is, the newest on the right. */
function Bars({ levels }: { levels: number[] }) {
  const newest = [...Array<number>(BARS).fill(0), ...levels].slice(-BARS);
  return (
    <span aria-hidden="true" className="talk-bars">
      {newest.map((level, index) => (
        <i
          // biome-ignore lint/suspicious/noArrayIndexKey: the bars move through fixed places.
          key={index}
          style={{ transform: `scaleY(${Math.max(0.16, Math.min(1, level))})` }}
        />
      ))}
    </span>
  );
}
