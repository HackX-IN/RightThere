import { createContext, type ReactNode, useContext, useState } from "react";
import { type Bot, useBots, useModels } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx";
import { BotAvatar, readLook } from "./avatar.tsx";

/** Goes to a bot's own chat, with its details beside it when asked for. */
export const ShowBot = createContext<(botId: string, details: boolean) => void>(() => {});

export const PERMISSION_NAMES: Record<Bot["permission"], string> = {
  smart: "Auto",
  auto: "My rules",
  ask: "Always ask",
};

/** The first line of what a bot was told to be, which is usually what it is for. */
export const aboutBot = (bot: Bot) => bot.role.trim().split("\n")[0] ?? "";

/** Who a bot is, on hovering over or pressing its picture or name. */
export function BotCard({ botId, children }: { botId: string | null; children: ReactNode }) {
  const bot = useBots().data?.find(({ id }) => id === botId);
  const [open, setOpen] = useState(false);
  if (!bot) return <>{children}</>;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        openOnHover
        delay={350}
        render={
          <button
            type="button"
            aria-label={`About ${bot.name}`}
            className="flex cursor-pointer items-center gap-2 rounded-full outline-none focus-visible:outline-2 focus-visible:outline-focus"
          />
        }
      >
        {children}
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-72 gap-3 p-3.5">
        {open ? <Card bot={bot} close={() => setOpen(false)} /> : null}
      </PopoverContent>
    </Popover>
  );
}

function Card({ bot, close }: { bot: Bot; close: () => void }) {
  const show = useContext(ShowBot);
  const model = useModels(bot.engine).data?.find(({ id }) => id === bot.model)?.label ?? bot.model;
  const go = (details: boolean) => {
    close();
    show(bot.id, details);
  };
  return (
    <>
      <div className="flex items-center gap-3">
        <BotAvatar look={readLook(bot.avatar, bot.id)} size={40} />
        <div className="min-w-0">
          <p dir="auto" className="truncate text-body-lg font-semibold">
            {bot.name}
          </p>
          <p className="truncate text-label text-ink-tertiary">
            {model} · {PERMISSION_NAMES[bot.permission]}
          </p>
        </div>
      </div>
      {aboutBot(bot) ? (
        <p dir="auto" className="line-clamp-3 text-body-sm text-ink-secondary">
          {aboutBot(bot)}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button size="sm" className="flex-1" onClick={() => go(false)}>
          Open chat
        </Button>
        <Button size="sm" variant="outline" className="flex-1" onClick={() => go(true)}>
          Details
        </Button>
      </div>
    </>
  );
}
