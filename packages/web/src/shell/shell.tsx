// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ShowBot } from "../bots/bot-card.tsx";
import type { ReadyBot } from "../bots/ready-bots.ts";
import { SeeActivity } from "../chat/actions.tsx";
import { ChatColumn } from "../chat/chat-column.tsx";
import { api, type Bot, isLive, useMeetings, useSave, useThreads } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";
import { hasMod, shortcutKey } from "../lib/keys.ts";
import { Lazy, lazyPart, loadParts } from "../lib/lazy-part.tsx";
import { useLive } from "../lib/live.ts";
import { setPreference } from "../lib/preferences.ts";
import type { SettingsSection } from "../settings/sections.ts";
import { useShowBrowser, useWork } from "../work/work.ts";
import { KeyLock } from "./key-lock.tsx";
import { openThread, useOpenThreadId } from "./route.ts";
import { SidePanel } from "./side-panel.tsx";
import { Offline, Sidebar } from "./sidebar.tsx";
import { useSeen } from "./unread.ts";

const BotPanel = lazyPart(async () => (await import("../bots/bot-panel.tsx")).BotPanel);
const GroupPanel = lazyPart(async () => (await import("../bots/group-panel.tsx")).GroupPanel);
const CreateGroupPanel = lazyPart(
  async () => (await import("../bots/group-panel.tsx")).CreateGroupPanel,
);
const WorkPanel = lazyPart(async () => (await import("../work/work-panel.tsx")).WorkPanel);
const CreateBotDialog = lazyPart(
  async () => (await import("../bots/create-bot-dialog.tsx")).CreateBotDialog,
);
const SettingsDialog = lazyPart(
  async () => (await import("../settings/settings-dialog.tsx")).SettingsDialog,
);
const SkillsDialog = lazyPart(
  async () => (await import("../settings/skills-dialog.tsx")).SkillsDialog,
);
const MeetingStage = lazyPart(
  async () => (await import("../voice/meeting-stage.tsx")).MeetingStage,
);
const PageTalk = lazyPart(async () => (await import("../voice/talk-panel.tsx")).PageTalk);
const Notices = lazyPart(async () => (await import("../notices/cards.tsx")).Notices);
const LiveMeetingBar = lazyPart(
  async () => (await import("../voice/meeting-stage.tsx")).LiveMeetingBar,
);

export type Panel = "details" | "create-group" | "work" | null;

export function Shell({ bots, onSignOut }: { bots: Bot[]; onSignOut: () => void }) {
  const connected = useLive();
  const threads = useThreads();
  const openId = useOpenThreadId();
  const [panel, setPanel] = useState<Panel>(null);
  const [drawer, setDrawer] = useState(false);
  const [creatingBot, setCreatingBot] = useState<ReadyBot | boolean>(false);
  /** The meeting that covers the window. */
  const [stage, setStage] = useState<string | null>(null);
  const meetings = useMeetings();
  const liveMeetings = meetings.data?.filter(isLive) ?? [];
  const shownMeeting = meetings.data?.find(({ id }) => id === stage);
  const [settings, setSettings] = useState<SettingsSection | null>(null);
  /** Open on the list, or on one that a bot suggests. */
  const [skillsOpen, setSkillsOpen] = useState<boolean | { draft: string }>(false);
  const [activityOf, setActivityOf] = useState("");
  const seeActivity = useCallback((bot: string) => {
    setActivityOf(bot);
    setSettings("activity");
  }, []);

  const list = threads.data;
  const ready = list !== undefined;
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => void loadParts(), 1000);
    return () => clearTimeout(timer);
  }, [ready]);
  const thread = list?.find(({ id }) => id === openId);
  useEffect(() => {
    // Only spares the first action a wait, so nothing is said when it fails.
    if (openId) void api.threads.opened({ id: openId }).catch(() => {});
    // The talk window of the desktop app is a page of its own.
    if (openId) setPreference("talk-chat", openId);
  }, [openId]);
  const newest = list?.[0]?.id;
  const missing = list !== undefined && !thread;
  useEffect(() => {
    if (missing && newest) openThread(newest);
  }, [missing, newest]);

  const seen = useSeen(thread);
  const members = useMemo(
    () => (thread?.botIds ?? []).flatMap((id) => bots.find((bot) => bot.id === id) ?? []),
    [thread, bots],
  );
  const [firstBot] = members;

  const open = (id: string) => {
    setDrawer(false);
    setPanel((current) => (current === "create-group" ? null : current));
    openThread(id);
  };

  /** The bot whose browser the owner opened, in the chat where they did. */
  const [asked, setAsked] = useState<{ botId: string; threadId: string } | null>(null);
  const work = useWork(thread?.id ?? "").data;
  const isWorking = work?.some(({ status }) => status === "running") ?? false;
  const workOn = isWorking ? work?.at(-1)?.messageId : undefined;
  const shownFor = useRef<number | undefined>(undefined);
  const [byItself, setByItself] = useState(false);
  useEffect(() => {
    // Once per reply: whoever closes the panel does not want it back at the next step.
    if (workOn === undefined || shownFor.current === workOn) return;
    shownFor.current = workOn;
    // On a small window it would cover the chat.
    if (!matchMedia("(min-width: 64rem)").matches) return;
    setByItself(true);
    setPanel((current) => current ?? "work");
  }, [workOn]);
  const toggle = (which: Panel) => {
    setByItself(false);
    setPanel((current) => (current === which ? null : which));
  };
  const showBrowser = useCallback(
    (botId: string) => {
      const chat = list?.find(({ kind, botIds }) => kind === "direct" && botIds[0] === botId);
      if (!chat) return;
      setSettings(null);
      setByItself(false);
      setAsked({ botId, threadId: chat.id });
      setPanel("work");
      openThread(chat.id);
    },
    [list],
  );
  useShowBrowser(showBrowser);

  const newChat = useSave(
    (botId: string) => api.threads.create({ title: "New chat", botIds: [botId] }),
    ({ id }) => open(id),
  );

  const showBot = (botId: string, details: boolean) => {
    const show = (threadId: string) => {
      open(threadId);
      setPanel(details ? "details" : null);
    };
    const own = threads.data?.find(({ kind, botIds }) => kind === "direct" && botIds[0] === botId);
    if (own) show(own.id);
    else void api.threads.create({ title: "New chat", botIds: [botId] }).then(({ id }) => show(id));
  };

  const startChat = () => {
    if (!firstBot || newChat.isPending) return;
    // One that nobody has written in is as good as a new one.
    const unused = threads.data?.find(
      ({ kind, botIds, last, title }) =>
        kind === "direct" && botIds[0] === firstBot.id && !last && title === "New chat",
    );
    if (unused) open(unused.id);
    else newChat.mutate(firstBot.id);
  };
  const openListed = (pick: (current: number) => number) => {
    const rows = [...document.querySelectorAll<HTMLElement>("nav [data-chat]")];
    const at = rows.findIndex((row) => row.dataset.chat === openId);
    const next = rows[pick(at)]?.dataset.chat;
    if (next) open(next);
  };
  const shortcuts = useRef<Record<string, () => void>>({});
  shortcuts.current = {
    ",": () => setSettings("general"),
    "/": () => setSettings("shortcuts"),
    "shift+o": startChat,
    "shift+d": () => setPanel((now) => (now === "details" ? null : "details")),
    "shift+l": () => setPanel((now) => (now === "work" ? null : "work")),
    "shift+s": () => setSkillsOpen(true),
    "shift+a": () => seeActivity(""),
    j: () => document.querySelector<HTMLElement>('textarea[name="chat-message"]')?.focus(),
    // The chats as the list shows them, from the top.
    ...Object.fromEntries(
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map((place) => [
        String(place),
        () => openListed(() => place - 1),
      ]),
    ),
    "alt+arrowup": () => openListed((at) => at - 1),
    "alt+arrowdown": () => openListed((at) => at + 1),
  };
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const key = shortcutKey(event);
      // Alt with an arrow steps through the chats. Everything else goes with Ctrl or Command.
      const stepping = event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
      if (!stepping && (!hasMod(event) || event.altKey)) return;
      const name = stepping ? `alt+${key}` : event.shiftKey && key !== "/" ? `shift+${key}` : key;
      const run = shortcuts.current[name];
      if (!run) return;
      event.preventDefault();
      run();
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, []);

  return (
    <SeeActivity.Provider value={seeActivity}>
      <ShowBot.Provider value={showBot}>
        <div className="relative flex h-full min-w-0 overflow-hidden">
          <Sidebar
            bots={bots}
            threads={list}
            failed={threads.isError}
            onRetry={() => void threads.refetch()}
            connected={connected}
            openId={openId}
            seen={seen}
            drawer={drawer}
            onCloseDrawer={() => setDrawer(false)}
            onOpen={open}
            onCreateBot={(ready) => setCreatingBot(ready ?? true)}
            onCreateGroup={() => {
              setDrawer(false);
              setPanel("create-group");
            }}
            onSettings={setSettings}
            onNewChat={startChat}
            onSkills={() => setSkillsOpen(true)}
            onSignOut={onSignOut}
          />
          {/* On a phone the chat list, which says it too, is out of sight. */}
          <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center md:hidden">
            <Offline connected={connected} mini={false} />
          </div>
          <ChatColumn
            key={thread?.id ?? "none"}
            thread={thread}
            members={members}
            bots={bots}
            loading={list === undefined && !threads.isError}
            connected={connected}
            panelOpen={panel === "details"}
            drawerOpen={drawer}
            covered={panel === "create-group" || (panel !== null && thread !== undefined)}
            onOpenDrawer={() => setDrawer(true)}
            onTogglePanel={() => toggle("details")}
            workOpen={panel === "work"}
            working={isWorking}
            onToggleWork={() => toggle("work")}
            onOpenModels={() => setSettings("models")}
            onOpenMemory={() => setSettings("memory")}
            onReviewSkill={(draft) => setSkillsOpen({ draft })}
            onOpenSkills={() => setSkillsOpen(true)}
            onOpenTools={() => setSettings("tools")}
            onNewChat={startChat}
            live={
              <>
                <KeyLock />
                {liveMeetings.map((meeting) => (
                  <Lazy
                    part={LiveMeetingBar}
                    key={meeting.id}
                    meeting={meeting}
                    bot={bots.find(({ id }) => id === meeting.botId)}
                    onOpen={() => setStage(meeting.id)}
                  />
                ))}
              </>
            }
          />
          <SidePanel
            open={panel === "create-group" || (panel !== null && thread !== undefined)}
            wide={panel === "work"}
            quiet={byItself}
            onClose={() => setPanel(null)}
          >
            {panel === "create-group" ? (
              <Lazy
                part={CreateGroupPanel}
                bots={bots}
                onClose={() => setPanel(null)}
                onCreated={open}
              />
            ) : panel === "work" && thread ? (
              <Lazy
                part={WorkPanel}
                key={thread.id}
                threadId={thread.id}
                members={members}
                askedBrowser={asked?.threadId === thread.id ? asked.botId : null}
                onClose={() => {
                  setAsked(null);
                  setPanel(null);
                }}
              />
            ) : thread?.kind === "group" ? (
              <Lazy
                part={GroupPanel}
                key={thread.id}
                thread={thread}
                members={members}
                onClose={() => setPanel(null)}
              />
            ) : thread && firstBot ? (
              <Lazy
                part={BotPanel}
                key={firstBot.id}
                bot={firstBot}
                thread={thread}
                onClose={() => setPanel(null)}
                onOpen={open}
                onOpenTools={() => setSettings("tools")}
                onOpenSchedules={() => setSettings("schedules")}
                onNewChat={startChat}
                onOpenWork={() => toggle("work")}
              />
            ) : null}
          </SidePanel>
          {creatingBot ? (
            <Lazy
              part={CreateBotDialog}
              ready={typeof creatingBot === "object" ? creatingBot : undefined}
              onCancel={() => setCreatingBot(false)}
              onCreated={(id) => {
                setCreatingBot(false);
                open(id);
              }}
            />
          ) : null}
          {settings ? (
            <Lazy
              part={SettingsDialog}
              section={settings}
              onSection={setSettings}
              activityOf={activityOf}
              onClose={() => {
                setSettings(null);
                setActivityOf("");
              }}
              onOpen={(threadId) => {
                setSettings(null);
                open(threadId);
              }}
              onMeeting={(id) => {
                setSettings(null);
                setStage(id);
              }}
              onReviewSkill={(draft) => {
                setSettings(null);
                setSkillsOpen({ draft });
              }}
            />
          ) : null}
          {shownMeeting ? (
            <Lazy
              part={MeetingStage}
              meeting={shownMeeting}
              bot={bots.find(({ id }) => id === shownMeeting.botId)}
              bots={bots}
              onMinimize={() => setStage(null)}
            />
          ) : null}
          {skillsOpen ? (
            <Lazy
              part={SkillsDialog}
              draftId={skillsOpen === true ? undefined : skillsOpen.draft}
              onClose={() => setSkillsOpen(false)}
            />
          ) : null}
          {desktop?.talkWindow ? null : <Lazy part={PageTalk} chat={thread?.id} />}
          <Lazy
            part={Notices}
            threads={list}
            meetings={meetings.data}
            bots={bots}
            looking={{
              thread: settings || stage || skillsOpen || creatingBot ? undefined : thread?.id,
              meeting: stage ?? undefined,
              settings: settings ?? undefined,
            }}
            onOpen={(target) => {
              setSkillsOpen(false);
              setCreatingBot(false);
              setSettings("settings" in target ? target.settings : null);
              setStage("meeting" in target ? target.meeting : null);
              if ("thread" in target) open(target.thread);
            }}
          />
        </div>
      </ShowBot.Provider>
    </SeeActivity.Provider>
  );
}
