import { useState } from "react";
import { BotAvatar, COLORS, KINDS } from "../bots/avatar.tsx";
import { SettingsCard, SettingsGroup, SettingsListRow, SettingsRow } from "./rows.tsx";
import { Subpage } from "./subpage.tsx";

// Filled in by vite.config.ts.
declare const __VERSION__: string;
declare const __NOTICE__: string;

const CREW = [6, 1, 8].map((index, at) => ({
  kind: KINDS[index] ?? "bear",
  color: COLORS[at * 3 + 1] ?? COLORS[0],
}));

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
        <p className="mt-3 text-label text-ink-tertiary">Version {__VERSION__}</p>
      </SettingsCard>
      <SettingsGroup>
        <SettingsRow label="Free and open source" description="Apache License 2.0" />
        <SettingsRow
          label="Private by design"
          description="Your chats, memory and keys stay where your bots live. There is no tracking."
        />
        <SettingsListRow label="Work of others in RightThere" onClick={() => setReading(true)} />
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
