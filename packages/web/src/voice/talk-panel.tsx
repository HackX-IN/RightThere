import { Check, Mic, MicOff, Square, Volume2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { BotAvatar, GroupAvatar, type Mood, readLook } from "../bots/avatar.tsx";
import { queryClient, useBots, useThreads, useVoice } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";
import { preference, usePreference } from "../lib/preferences.ts";
import { Button } from "../ui/button.tsx";
import { Talk, type TalkState } from "./talk.ts";
import { endsShortcut, keysOf, Presses, shortcutOf } from "./talk-key.ts";
import { talkParts } from "./talk-parts.ts";

/** Room for the shadow, inside the window of the desktop app. */
const MARGIN = 16;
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
      else if ((at === "ready" || at === "approved") && event.key === "Enter") talk.sendNow();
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
  if (state.at === "idle") return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-60 flex justify-center px-4">
      <Panel talk={talk} state={state} keys={keys} chat={chat} />
    </div>
  );
}

/** In the desktop app: the small window that the keys open from any program. */
export function WindowTalk() {
  const threads = useThreads();
  const [keys, setKeys] = useState("");
  const [chat, setChat] = useState<string>();
  const { talk, state, press, presses } = useTalk(keys, chat);
  const isIdle = state.at === "idle";
  const isAsked = state.at === "thinking" || state.at === "asking" || state.at === "doing";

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
    if (isIdle) void desktop?.talkWindow?.(0);
  }, [isIdle]);

  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const sizes = new ResizeObserver(([entry]) => {
      const height = entry?.target.getBoundingClientRect().height ?? 0;
      if (height > 0) void desktop?.talkWindow?.(Math.min(600, Math.ceil(height)));
    });
    if (!isIdle) sizes.observe(box.current);
    return () => sizes.disconnect();
  }, [isIdle]);
  return (
    <div className="fixed inset-x-0 bottom-0" ref={box} style={{ padding: MARGIN }}>
      {isIdle ? null : (
        <Panel
          talk={talk}
          state={state}
          keys={keys}
          chat={chat}
          onOpen={() => void desktop?.window("show")}
        />
      )}
    </div>
  );
}

const MOODS: Partial<Record<TalkState["at"], Mood>> = { thinking: "thinking", speaking: "writing" };

function Panel({
  talk,
  state,
  keys,
  chat,
  onOpen,
}: {
  talk: Talk;
  state: TalkState;
  keys: string;
  chat: string | undefined;
  onOpen?: () => void;
}) {
  const bots = useBots().data;
  const thread = useThreads().data?.find(({ id }) => id === chat);
  const members = (thread?.botIds ?? []).flatMap((id) => bots?.find((bot) => bot.id === id) ?? []);
  const [bot] = members;
  const name = members.length === 1 ? bot?.name : thread?.title;
  const canStop = state.at === "thinking" || state.at === "speaking";
  return (
    <section
      aria-label="Talk"
      className="elevated pointer-events-auto w-full max-w-[408px] rounded-[22px] p-3 text-ink shadow-composer"
    >
      <div className="flex items-center gap-2.5">
        {members.length > 1 ? (
          <GroupAvatar members={members.map((one) => readLook(one.avatar, one.id))} size={28} />
        ) : bot ? (
          <BotAvatar
            look={readLook(bot.avatar, bot.id)}
            size={28}
            mood={MOODS[state.at] ?? "idle"}
          />
        ) : null}
        <p className="min-w-0 flex-1 truncate text-body-sm font-medium">{name ?? "RightThere"}</p>
        {canStop ? (
          <Button variant="outline" size="sm" onClick={() => void talk.stop()}>
            <Square aria-hidden="true" />
            Stop
          </Button>
        ) : null}
        {onOpen && (canStop || state.at === "over" || state.at === "asking") ? (
          <Button variant="secondary" size="sm" onClick={onOpen}>
            Open chat
          </Button>
        ) : null}
        <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={() => talk.cancel()}>
          <X />
        </Button>
      </div>
      <div className="mt-2 px-0.5" aria-live="polite">
        <Now talk={talk} state={state} keys={keys} />
      </div>
    </section>
  );
}

const QUIET = "text-body-sm text-ink-secondary";
/** All of it has to be there to read, so it scrolls. */
const ACTION = "scroller max-h-40 overflow-y-auto text-body [overflow-wrap:anywhere]";
const WORDS = "line-clamp-4 text-body [overflow-wrap:anywhere]";

function Now({ talk, state, keys }: { talk: Talk; state: TalkState; keys: string }) {
  switch (state.at) {
    case "idle":
      return null;
    case "listening":
      return (
        <div className="flex h-9 items-center gap-2.5">
          <Mic aria-hidden="true" className="size-4 shrink-0 text-danger" />
          <span className={`flex-1 ${QUIET}`}>
            Listening. Let go to send, or press {keysOf(keys).join(" ")} again.
          </span>
          <Bars levels={state.levels} />
        </div>
      );
    case "writing":
      return <p className={QUIET}>Writing down what you said…</p>;
    case "ready":
      return (
        <>
          <p className={WORDS}>{state.text}</p>
          <div className="mt-2.5 flex items-center justify-end gap-2">
            <span className={`flex-1 ${QUIET}`}>Sending in a moment</span>
            <Button variant="secondary" size="sm" onClick={() => talk.cancel()}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => talk.sendNow()}>
              Send
            </Button>
          </div>
        </>
      );
    case "thinking":
      return (
        <>
          <p className={WORDS}>{state.asked}</p>
          <p className={`mt-1 ${QUIET}`}>Thinking…</p>
        </>
      );
    case "speaking":
      return (
        <div className="flex gap-2.5">
          <Volume2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink-secondary" />
          <div className="min-w-0 flex-1">
            <p className={WORDS}>{state.said}</p>
            <p className={`mt-1 ${QUIET}`}>
              {state.canInterrupt
                ? "Speak to cut it short, or say stop."
                : `Press ${keysOf(keys).join(" ")} to cut it short.`}
            </p>
          </div>
        </div>
      );
    case "asking":
      return (
        <div className="flex gap-2.5">
          <Volume2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink-secondary" />
          <div className="min-w-0 flex-1">
            <p className={ACTION}>{state.say}</p>
            <p className={`mt-1.5 ${state.isRead ? "text-body-sm" : QUIET}`}>
              {state.isRead
                ? `Hold ${keysOf(keys).join(" ")} and say ${state.answers.map((one) => `“${one}”`).join(" or ")}. Say “no” to decline.`
                : "Listen to all of it first."}
            </p>
          </div>
        </div>
      );
    case "approved":
      return (
        <>
          <p className="flex items-center gap-2 text-body-sm font-medium">
            <Check aria-hidden="true" className="size-4 shrink-0 text-success" />
            You approved this by voice
          </p>
          <p className={`mt-1 ${ACTION}`}>{state.say}</p>
          <div className="mt-2.5 flex items-center justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => talk.cancel()}>
              Take it back
            </Button>
            <Button size="sm" onClick={() => talk.sendNow()}>
              Do it now
            </Button>
          </div>
        </>
      );
    case "doing":
      return (
        <>
          <p className={ACTION}>{state.say}</p>
          <p className={`mt-1 ${QUIET}`}>Doing it…</p>
        </>
      );
    case "over":
      return (
        <p
          role={state.problem ? "alert" : undefined}
          className={`flex items-center gap-2 ${QUIET}`}
        >
          {state.problem ? <MicOff aria-hidden="true" className="size-4 shrink-0" /> : null}
          {state.text}
        </p>
      );
  }
}

function Bars({ levels }: { levels: number[] }) {
  return (
    <span
      aria-hidden="true"
      className="flex h-7 w-24 shrink-0 items-center justify-end gap-[3px] overflow-hidden"
    >
      {levels.map((level, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: the bars move through fixed places.
          key={index}
          className="w-[3px] shrink-0 rounded-full bg-ink/45"
          style={{ height: `${Math.max(12, level * 100)}%` }}
        />
      ))}
    </span>
  );
}
