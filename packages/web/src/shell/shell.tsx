// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useEffect, useMemo, useState } from "react";
import { BotPanel } from "../bots/bot-panel.tsx";
import { CreateBotDialog } from "../bots/create-bot-dialog.tsx";
import { CreateGroupPanel, GroupPanel } from "../bots/group-panel.tsx";
import { ChatColumn } from "../chat/chat-column.tsx";
import { api, type Bot, useSave, useThreads } from "../lib/api.ts";
import { useLive } from "../lib/live.ts";
import { SettingsDialog, type SettingsSection } from "../settings/settings-dialog.tsx";
import { SkillsDialog } from "../settings/skills-dialog.tsx";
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
  const [creatingBot, setCreatingBot] = useState(false);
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
        onCreateBot={() => setCreatingBot(true)}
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
        onNewChat={() => firstBot && !newChat.isPending && newChat.mutate(firstBot.id)}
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
        />
      ) : null}
      {skillsOpen ? <SkillsDialog onClose={() => setSkillsOpen(false)} /> : null}
    </div>
  );
}
