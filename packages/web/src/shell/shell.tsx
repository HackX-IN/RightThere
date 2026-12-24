// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useEffect, useMemo, useRef, useState } from "react";
import { BotPanel } from "../bots/bot-panel.tsx";
import { CreateBotDialog } from "../bots/create-bot-dialog.tsx";
import { CreateGroupPanel, GroupPanel } from "../bots/group-panel.tsx";
import type { ReadyBot } from "../bots/ready-bots.ts";
import { ChatColumn } from "../chat/chat-column.tsx";
import { api, type Bot, useSave, useThreads } from "../lib/api.ts";
import { useLive } from "../lib/live.ts";
import { useNotices } from "../lib/notices.ts";
import { isLive, useMeetings } from "../settings/meetings.tsx";
import { SettingsDialog, type SettingsSection } from "../settings/settings-dialog.tsx";
import { SkillsDialog } from "../settings/skills-dialog.tsx";
import { useVoice } from "../settings/voice.tsx";
import { CallClient } from "../voice/call-client.ts";
import { CallStage, LiveCallBar } from "../voice/call-stage.tsx";
import { LiveMeetingBar, MeetingStage } from "../voice/meeting-stage.tsx";
import { openThread, useOpenThreadId } from "./route.ts";
import { SidePanel } from "./side-panel.tsx";
import { Sidebar } from "./sidebar.tsx";
import { useSeen } from "./unread.ts";

export type Panel = "details" | "create-group" | null;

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

  const newChat = useSave(
    (botId: string) => api.threads.create({ title: "New chat", botIds: [botId] }),
    ({ id }) => open(id),
  );

  useNotices(list, bots, open);

  const startCall = () => {
    const phase = call?.client.state().phase;
    if (phase && phase !== "ended") return setStage("call");
    if (thread?.kind !== "direct" || !firstBot) return;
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

  const startChat = () => firstBot && !newChat.isPending && newChat.mutate(firstBot.id);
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
      const key = event.key.toLowerCase();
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
        onSkills={() => setSkillsOpen(true)}
        onSignOut={onSignOut}
      />
      <ChatColumn
        key={thread?.id ?? "none"}
        thread={thread}
        members={members}
        bots={bots}
        loading={list === undefined && !threads.isError}
        connected={connected}
        panelOpen={panel === "details"}
        drawerOpen={drawer}
        onOpenDrawer={() => setDrawer(true)}
        onTogglePanel={() => setPanel((current) => (current === "details" ? null : "details"))}
        onOpenModels={() => setSettings("models")}
        onOpenSkills={() => setSkillsOpen(true)}
        onNewChat={startChat}
        onCall={startCall}
        live={
          (call && stage !== "call") || liveMeetings.length > 0 ? (
            <>
              {call && stage !== "call" ? (
                <LiveCallBar
                  call={call.client}
                  onOpen={() => {
                    open(call.threadId);
                    setStage("call");
                  }}
                  onClose={endCall}
                />
              ) : null}
              {liveMeetings.map((meeting) => (
                <LiveMeetingBar
                  key={meeting.id}
                  meeting={meeting}
                  onOpen={() => setStage(meeting.id)}
                />
              ))}
            </>
          ) : null
        }
      />
      <SidePanel
        open={panel === "create-group" || (panel === "details" && thread !== undefined)}
        onClose={() => setPanel(null)}
      >
        {panel === "create-group" ? (
          <CreateGroupPanel bots={bots} onClose={() => setPanel(null)} onCreated={open} />
        ) : thread?.kind === "group" ? (
          <GroupPanel
            key={thread.id}
            thread={thread}
            members={members}
            onClose={() => setPanel(null)}
          />
        ) : thread && firstBot ? (
          <BotPanel
            key={firstBot.id}
            bot={firstBot}
            thread={thread}
            onClose={() => setPanel(null)}
            onOpen={open}
            onOpenTools={() => setSettings("tools")}
          />
        ) : null}
      </SidePanel>
      {creatingBot ? (
        <CreateBotDialog
          ready={typeof creatingBot === "object" ? creatingBot : undefined}
          onCancel={() => setCreatingBot(false)}
          onCreated={(id) => {
            setCreatingBot(false);
            open(id);
          }}
        />
      ) : null}
      {settings ? (
        <SettingsDialog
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
        <CallStage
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
        <MeetingStage
          meeting={shownMeeting}
          bot={bots.find(({ id }) => id === shownMeeting.botId)}
          onMinimize={() => setStage(null)}
        />
      ) : null}
      {skillsOpen ? <SkillsDialog onClose={() => setSkillsOpen(false)} /> : null}
    </div>
  );
}
