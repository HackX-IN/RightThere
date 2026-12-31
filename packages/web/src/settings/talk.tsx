import { Mic, Speech } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { desktop } from "../lib/desktop.ts";
import { mac } from "../lib/keys.ts";
import { setPreference, usePreference } from "../lib/preferences.ts";
import { Button } from "../ui/button.tsx";
import { keysOf, shortcutOf } from "../voice/talk-key.ts";
import { SettingsGroup, SettingsRow, SettingsSwitchRow } from "./rows.tsx";
import { useChoices } from "./use-choices.ts";

/** Which keys the owner holds to talk, and whether they can speak over the answer. */
export function TalkSettings() {
  const { own, choose } = useChoices();
  const inPage = usePreference("talk-keys");
  const over = usePreference("talk-over");
  const [asking, setAsking] = useState(false);
  // An app from before this feature has no such window.
  const canEverywhere = desktop?.talkWindow !== undefined;
  const keys = canEverywhere ? (own?.talk ?? "") : inPage;
  const save = (next: string) => {
    setAsking(false);
    if (canEverywhere) choose.mutate({ talk: next });
    else setPreference("talk-keys", next);
  };
  const isTaken = canEverywhere && own?.talkTaken === true;
  return (
    <SettingsGroup title="Talk to your bots">
      <SettingsRow
        icon={<Mic />}
        label="Hold to talk"
        description={
          isTaken
            ? "Another program uses these keys. Choose others."
            : `What you said is shown for a moment, then sent to the open chat. ${canEverywhere ? "Works in every program." : "Works while this page is in front."}`
        }
        control={
          asking ? (
            <KeyCatcher onKeys={save} onCancel={() => setAsking(false)} />
          ) : (
            <span className="flex items-center gap-2">
              {keys ? (
                <Button variant="ghost" size="sm" onClick={() => save("")}>
                  Turn off
                </Button>
              ) : null}
              <Button variant="secondary" size="sm" onClick={() => setAsking(true)}>
                {keys ? keysOf(keys).join(mac ? " " : " + ") : "Choose keys"}
              </Button>
            </span>
          )
        }
      />
      <SettingsSwitchRow
        icon={<Speech />}
        label="Speak over an answer"
        description="The microphone also listens while a bot answers you aloud, so that you can cut it short or say stop. Nothing said then is sent or approved."
        checked={over === "on"}
        onCheckedChange={(on) => setPreference("talk-over", on ? "on" : "off")}
      />
    </SettingsGroup>
  );
}

function KeyCatcher({
  onKeys,
  onCancel,
}: {
  onKeys: (keys: string) => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLButtonElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <Button
      ref={box}
      variant="secondary"
      size="sm"
      aria-label={`Press the keys to talk with, such as ${mac ? "Control, Shift and Space" : "Ctrl, Shift and Space"}`}
      onClick={onCancel}
      onBlur={onCancel}
      onKeyDown={(event) => {
        // Tab has to leave, for whoever has only the keyboard.
        if (event.key === "Tab") return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") return onCancel();
        const keys = shortcutOf(event.nativeEvent);
        if (keys) onKeys(keys);
      }}
      onKeyUp={(event) => event.preventDefault()}
    >
      Press the keys…
    </Button>
  );
}
