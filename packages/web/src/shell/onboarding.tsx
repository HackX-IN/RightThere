// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { useState } from "react";
import { BotAvatar, COLORS, KINDS } from "../bots/avatar.tsx";
import { CreateBotDialog } from "../bots/create-bot-dialog.tsx";
import { useEngines } from "../lib/api.ts";
import { EngineRows } from "../settings/engines.tsx";
import { Button } from "../ui/button.tsx";
import { openThread } from "./route.ts";

const CREW = [0, 3, 5, 9].map((index, at) => ({
  kind: KINDS[index] ?? "bear",
  color: COLORS[at * 2] ?? COLORS[0],
}));

export function Onboarding() {
  const engines = useEngines();
  const [creating, setCreating] = useState(false);
  const ready = engines.data?.some(({ state }) => state === "ready") ?? false;
  return (
    <main className="grid h-full place-items-center overflow-y-auto p-6">
      <div className="w-full max-w-md">
        <div className="mb-8 flex gap-2">
          {CREW.map((look) => (
            <BotAvatar key={look.kind} look={look} size={64} />
          ))}
        </div>
        <h1 className="text-display font-medium text-foreground">Connect a model</h1>
        <p className="mt-3 text-body text-muted-foreground">
          Your bots think with the AI plan you already have. RightThere uses the app you signed in
          to and never sees your password.
        </p>
        <div className="mt-8">
          <EngineRows short />
        </div>
        <Button size="xl" className="mt-6" disabled={!ready} onClick={() => setCreating(true)}>
          Create your first bot
        </Button>
      </div>
      {creating ? (
        <CreateBotDialog onCancel={() => setCreating(false)} onCreated={openThread} />
      ) : null}
    </main>
  );
}
