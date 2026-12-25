// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReadyBot } from "../bots/ready-bots.ts";
import { ChatColumn } from "../chat/chat-column.tsx";
import { api, type Bot, isLive, useMeetings, useSave, useThreads, useVoice } from "../lib/api.ts";
import { shortcutKey } from "../lib/keys.ts";
import { Lazy, lazyPart, loadParts } from "../lib/lazy-part.tsx";
import { useLive } from "../lib/live.ts";
import { preference } from "../lib/preferences.ts";
import type { SettingsSection } from "../settings/sections.ts";
import { CallClient } from "../voice/call-client.ts";
import { useShowBrowser, useWork } from "../work/work.ts";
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
const CallStage = lazyPart(async () => (await import("../voice/call-stage.tsx")).CallStage);
const LiveCallBar = lazyPart(async () => (await import("../voice/call-stage.tsx")).LiveCallBar);
const MeetingStage = lazyPart(
  async () => (await import("../voice/meeting-stage.tsx")).MeetingStage,
);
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
  const [call, setCall] = useState<{ client: CallClient; bot: Bot; threadId: string } | null>(null);
  /** What covers the window: the call, or the meeting with this id. */
  const [stage, setStage] = useState<string | null>(null);
  const voice = useVoice();
  const meetings = useMeetings();
  const liveMeetings = meetings.data?.filter(isLive) ?? [];
  const shownMeeting = meetings.data?.find(({ id }) => id === stage);
  const [settings, setSettings] = useState<SettingsSection | null>(null);
  const [skillsOpen, setSkillsOpen] = useState(false);

  const list = threads.data;
  const ready = list !== undefined;
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => void loadParts(), 1000);
    return () => clearTimeout(timer);
  }, [ready]);
  const thread = list?.find(({ id }) => id === openId);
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

  const startCall = () => {
    const phase = call?.client.state().phase;
    if (phase && phase !== "ended") return setStage("call");
    if (preference("calls") === "off" || thread?.kind !== "direct" || !firstBot) return;
    // Without the speech model there is nothing to talk to yet.
    if (!voice.data?.hearing.ready) return setSettings("voice");
    const client = new CallClient(() => api.calls.start({ threadId: thread.id }));
    setCall({ client, bot: firstBot, threadId: thread.id });
    setStage("call");
    void client.start();
  };
  const endCall = () => {
    setCall(null);
    setStage((shown) => (shown === "call" ? null : shown));
  };
  // A call must not go on in a page that is gone, such as after signing out.
  const client = call?.client;
  useEffect(() => () => client?.hangUp(), [client]);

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
  const shortcuts = useRef<Record<string, () => void>>({});
  shortcuts.current = {
    ",": () => setSettings("general"),
    "/": () => setSettings("shortcuts"),
    "shift+o": startChat,
    "shift+u": startCall,
  };
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = shortcutKey(event);
      const run = shortcuts.current[event.shiftKey && key !== "/" ? `shift+${key}` : key];
      if (!run) return;
      event.preventDefault();
      run();
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, []);

  return (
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
        onOpenSkills={() => setSkillsOpen(true)}
        onOpenTools={() => setSettings("tools")}
        onNewChat={startChat}
        onCall={startCall}
        live={
          (call && stage !== "call") || liveMeetings.length > 0 ? (
            <>
              {call && stage !== "call" ? (
                <Lazy
                  part={LiveCallBar}
                  call={call.client}
                  onOpen={() => {
                    open(call.threadId);
                    setStage("call");
                  }}
                  onClose={endCall}
                />
              ) : null}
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
          ) : null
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
          onClose={() => setSettings(null)}
          onOpen={(threadId) => {
            setSettings(null);
            open(threadId);
          }}
          onMeeting={(id) => {
            setSettings(null);
            setStage(id);
          }}
        />
      ) : null}
      {call && stage === "call" ? (
        <Lazy
          part={CallStage}
          call={call.client}
          partner={call.bot}
          onMinimize={() => {
            open(call.threadId);
            setStage(null);
          }}
          onClose={endCall}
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
      {skillsOpen ? <Lazy part={SkillsDialog} onClose={() => setSkillsOpen(false)} /> : null}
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
  );
}
