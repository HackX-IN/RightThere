import {
  AtSign,
  Blocks,
  Camera,
  FileUp,
  Headphones,
  Image,
  ListChecks,
  Plus,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import type { ReactNode } from "react";
import { api, type Bot, useSave, useTools, useVoice } from "../lib/api.ts";
import { SourceLogo, sourceLabel } from "../settings/source-look.tsx";
import { Button } from "../ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";

const ROW = "min-h-10 gap-3 rounded-lg px-2.5 [&>svg:first-child]:size-[18px]";
const MODES = {
  smart: {
    label: "Auto",
    about:
      "Looks on its own, and makes small changes you clearly asked for. Always asks before sending, deleting, buying or publishing.",
    icon: Zap,
  },
  auto: {
    label: "My rules",
    about: "Reads on its own and runs what you allowed. Asks before anything else.",
    icon: ListChecks,
  },
  ask: { label: "Always ask", about: "Waits for your OK before every tool.", icon: ShieldCheck },
} as const;

export function AddMenu({
  members,
  sees,
  full,
  className,
  onCamera,
  onPhotos,
  onFiles,
  onMention,
  onSkills,
  onConnectApps,
}: {
  members: Bot[];
  /** What the models of this chat can look at. */
  sees: { image: boolean; pdf: boolean };
  /** No more files fit in this message. */
  full: boolean;
  className: string;
  onCamera: () => void;
  onPhotos: () => void;
  onFiles: () => void;
  /** Only in a group. */
  onMention?: (() => void) | undefined;
  onSkills: () => void;
  onConnectApps: () => void;
}) {
  const only = members.length === 1 ? members[0] : undefined;
  const hears = useVoice().data?.hearing.ready === true;
  const listen = useSave(async (botId: string) => {
    const { startListening } = await import("../voice/listen-client.ts");
    return startListening({ botId, title: "Meeting" });
  });
  const blind = sees.image ? undefined : `${only?.name ?? "These bots"} cannot see photos`;
  const modes = new Set(members.map(({ permission }) => permission));
  const mode = modes.size === 1 ? members[0]?.permission : undefined;
  const setMode = useSave((permission: keyof typeof MODES) =>
    Promise.all(members.map(({ id }) => api.bots.setPermission({ id, permission }))),
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="round"
            size="icon-sm"
            aria-label="Add to message"
            className={className}
          />
        }
      >
        <Plus />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-64 rounded-2xl p-1.5">
        <DropdownMenuItem className={ROW} disabled={full || !!blind} onClick={onCamera}>
          <Camera />
          <Two title="Camera" about={blind} />
        </DropdownMenuItem>
        <DropdownMenuItem className={ROW} disabled={full || !!blind} onClick={onPhotos}>
          <Image />
          <Two title="Photos" about={blind} />
        </DropdownMenuItem>
        <DropdownMenuItem className={ROW} onClick={onFiles}>
          <FileUp />
          <Two title="Files" about={sees.pdf ? "PDF and text" : "Text files"} />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {onMention ? (
          <DropdownMenuItem className={ROW} onClick={onMention}>
            <AtSign />
            Mention a bot
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem className={ROW} onClick={onSkills}>
          <Sparkles />
          Skills
        </DropdownMenuItem>
        {only ? (
          <DropdownMenuItem
            className={ROW}
            disabled={!hears}
            onClick={() => listen.mutate(only.id)}
          >
            <Headphones />
            <Two
              title="Listen to a meeting"
              about={
                listen.isError
                  ? "It did not start. Try again."
                  : hears
                    ? "You join, it takes notes"
                    : "Set up hearing under Voice first"
              }
            />
          </DropdownMenuItem>
        ) : null}
        {only ? (
          <Apps bot={only} onConnectApps={onConnectApps} />
        ) : (
          <DropdownMenuItem className={ROW} onClick={onConnectApps}>
            <Blocks />
            Apps
          </DropdownMenuItem>
        )}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className={ROW}>
            {mode === "ask" ? <ShieldCheck /> : mode === "smart" ? <Zap /> : <ListChecks />}
            <Two title="Permission" about={mode ? MODES[mode].label : "Differs by bot"} />
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-72 rounded-2xl">
            <DropdownMenuRadioGroup
              value={mode ?? ""}
              onValueChange={(next: keyof typeof MODES) => setMode.mutate(next)}
            >
              {(["smart", "auto", "ask"] as const).map((id) => {
                const { label, about, icon: Icon } = MODES[id];
                return (
                  <DropdownMenuRadioItem
                    key={id}
                    value={id}
                    className="gap-3 rounded-lg py-2 ps-2.5"
                  >
                    <Icon className="size-[18px]" />
                    <Two title={label} about={about} wrap />
                  </DropdownMenuRadioItem>
                );
              })}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Turns the connected apps on and off for the bot of this chat. */
function Apps({ bot, onConnectApps }: { bot: Bot; onConnectApps: () => void }) {
  const sources = useTools().data ?? [];
  const on = sources.filter(({ botIds }) => botIds.includes(bot.id)).length;
  const setBot = useSave((next: { id: string; on: boolean }) =>
    api.tools.setBot({ ...next, botId: bot.id }),
  );
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className={ROW}>
        <Blocks />
        <Two title="Apps" about={on === 0 ? "None on" : `${on} on`} />
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-80 w-60 overflow-y-auto rounded-2xl">
        {sources.map((source) => (
          <DropdownMenuCheckboxItem
            key={source.id}
            className="min-h-10 gap-3 rounded-lg ps-2.5"
            checked={source.botIds.includes(bot.id)}
            disabled={setBot.isPending}
            closeOnClick={false}
            onCheckedChange={(next) => setBot.mutate({ id: source.id, on: next })}
          >
            <SourceLogo source={source} className="size-6 rounded-md [&_svg]:size-3.5" />
            <span className="truncate">{sourceLabel(source)}</span>
          </DropdownMenuCheckboxItem>
        ))}
        {sources.length > 0 ? <DropdownMenuSeparator /> : null}
        <DropdownMenuItem className={ROW} onClick={onConnectApps}>
          <Plus />
          Connect apps
        </DropdownMenuItem>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function Two({ title, about, wrap }: { title: string; about?: ReactNode; wrap?: boolean }) {
  return (
    <span className="min-w-0 flex-1 text-start">
      <span className="block">{title}</span>
      {about ? (
        <span className={`block text-label text-ink-secondary ${wrap ? "" : "truncate"}`}>
          {about}
        </span>
      ) : null}
    </span>
  );
}
