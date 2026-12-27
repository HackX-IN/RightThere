import { useQuery } from "@tanstack/react-query";
import { Heart, RefreshCw, Scale, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { BotAvatar, COLORS, KINDS } from "../bots/avatar.tsx";
import { desktop } from "../lib/desktop.ts";
import { Button } from "../ui/button.tsx";
import {
  IconTile,
  SettingsCard,
  SettingsGroup,
  SettingsListRow,
  SettingsRow,
  SettingsSwitchRow,
} from "./rows.tsx";
import { Subpage } from "./subpage.tsx";
import { useChoices } from "./use-choices.ts";

// Filled in by vite.config.ts.
declare const __VERSION__: string;
declare const __BUILD__: string;
declare const __BUILT_AT__: number;
declare const __NOTICE__: string;

const CREW = [6, 1, 8].map((index, at) => ({
  kind: KINDS[index] ?? "bear",
  color: COLORS[at * 3 + 1] ?? COLORS[0],
}));

const BUILT = new Date(__BUILT_AT__).toLocaleString("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** Only in the desktop app: a server or a browser page is updated by whoever runs it. */
function Updates() {
  const { own, choose } = useChoices();
  const update = useQuery({
    queryKey: ["update", own?.updates],
    queryFn: async () => (await desktop?.update?.()) ?? null,
    enabled: own?.updates === true,
  });
  if (!desktop?.update || own?.updates === undefined) return null;
  const found = own.updates ? update.data : null;
  return (
    <SettingsGroup title="Updates">
      {found?.newer ? (
        <SettingsRow
          label={`Version ${found.newer.replace(/^v/, "")} is out`}
          description={`You have ${found.version}. Download it from the release page when it suits you.`}
          control={
            <Button variant="secondary" size="sm" onClick={() => void desktop?.update?.("open")}>
              Open release page
            </Button>
          }
        />
      ) : null}
      <SettingsSwitchRow
        icon={<RefreshCw />}
        label="Check for new versions"
        description="Once a day, the app asks GitHub (api.github.com) for the number of the newest release. Nothing about you or your bots is sent, though GitHub sees your internet address. Nothing is downloaded or installed."
        checked={own.updates}
        disabled={choose.isPending}
        onCheckedChange={(updates) => choose.mutate({ updates })}
      />
    </SettingsGroup>
  );
}

export function About() {
  const [reading, setReading] = useState(false);
  return (
    <>
      <SettingsCard className="flex flex-col items-center py-8 text-center">
        <div className="flex gap-1">
          {CREW.map((look) => (
            <BotAvatar key={look.kind} look={look} size={64} />
          ))}
        </div>
        <h3 className="mt-4 text-heading2 font-semibold">RightThere</h3>
        <p className="mt-1 text-body text-ink-secondary">I'm there, for anything.</p>
        <p className="mt-3 rounded-full bg-ink/[0.06] px-3 py-1 text-body-sm font-medium tabular-nums">
          Version {__VERSION__}
          {__VERSION__.startsWith("0.") ? " beta" : ""}
        </p>
        <p className="mt-2 text-label text-ink-tertiary tabular-nums select-text">
          Built {BUILT}
          {__BUILD__ ? ` from ${__BUILD__}` : ""}
        </p>
      </SettingsCard>
      <Updates />
      <SettingsGroup>
        <SettingsRow
          icon={<Scale />}
          label="Free and open source"
          description="Apache License 2.0"
        />
        <SettingsRow
          icon={<ShieldCheck />}
          label="Private by design"
          description="Your chats, memory and keys stay where your bots live. There is no tracking."
        />
        <SettingsListRow
          leading={
            <IconTile>
              <Heart />
            </IconTile>
          }
          label="Work of others in RightThere"
          onClick={() => setReading(true)}
        />
      </SettingsGroup>
      {reading ? (
        <Subpage title="Work of others" onBack={() => setReading(false)}>
          <SettingsCard>
            <pre className="font-sans text-body-sm whitespace-pre-wrap text-ink-secondary select-text wrap-anywhere">
              {__NOTICE__}
            </pre>
          </SettingsCard>
        </Subpage>
      ) : null}
    </>
  );
}
