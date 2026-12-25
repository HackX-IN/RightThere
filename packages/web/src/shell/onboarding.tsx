// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useState } from "react";
import { BotAvatar, COLORS, KINDS } from "../bots/avatar.tsx";
import { CreateBotDialog } from "../bots/create-bot-dialog.tsx";
import { useEngines } from "../lib/api.ts";
import { EngineRows } from "../settings/engines.tsx";
import { Button } from "../ui/button.tsx";
import { openThread } from "./route.ts";
import { WindowStrip } from "./window-buttons.tsx";

const CREW = [0, 3, 5, 9].map((index, at) => ({
  kind: KINDS[index] ?? "bear",
  color: COLORS[at * 2] ?? COLORS[0],
}));

export function Onboarding() {
  const engines = useEngines();
  const [creating, setCreating] = useState(false);
  const ready = engines.data?.some(({ state }) => state === "ready") ?? false;
  return (
    <main className="grid h-full place-items-center overflow-y-auto bg-panel p-6 pt-14">
      <WindowStrip />
      <div className="w-full max-w-[480px] animate-rise rounded-2xl border-[0.5px] border-ink/10 bg-app p-6 shadow-2xl">
        <div className="mb-5 flex justify-center gap-1">
          {CREW.map((look) => (
            <BotAvatar key={look.kind} look={look} size={64} />
          ))}
        </div>
        <h1 className="text-center text-balance text-heading3 font-semibold">
          Choose what your bots think with
        </h1>
        <p className="mx-auto mt-1.5 max-w-sm text-center text-body-sm text-pretty text-ink-secondary">
          They use the AI plan you already have. RightThere uses the app you signed in to and never
          sees your password.
        </p>
        <div className="mt-6">
          <EngineRows short />
        </div>
        <div className="mt-6 flex justify-end">
          <Button size="lg" disabled={!ready} onClick={() => setCreating(true)}>
            Create your first bot
          </Button>
        </div>
      </div>
      {creating ? (
        <CreateBotDialog onCancel={() => setCreating(false)} onCreated={openThread} />
      ) : null}
    </main>
  );
}
