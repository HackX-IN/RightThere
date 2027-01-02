import { AudioLines, Mic, ShieldCheck, Speech } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { api, errorText, useSave, useVoice } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";
import { mac } from "../lib/keys.ts";
import { setPreference, usePreference } from "../lib/preferences.ts";
import { Button } from "../ui/button.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { keysOf, shortcutOf } from "../voice/talk-key.ts";
import { SettingsGroup, SettingsRow, SettingsSwitchRow } from "./rows.tsx";
import { useChoices } from "./use-choices.ts";

const LIMITS = [
  { value: "off", label: "Nothing" },
  { value: "low", label: "Small things" },
  { value: "medium", label: "Also sending" },
  { value: "high", label: "Also deleting" },
  { value: "pay", label: "Also payments" },
] as const;
const MEANS: Record<(typeof LIMITS)[number]["value"], string> = {
  off: "Every action needs a click.",
  low: "Say “yes” to open a program or let a bot read something. Everything else needs a click.",
  medium:
    "A bot reads out the whole message or event first. Then “send it” or “create it” approves that one.",
  high: "For what cannot be undone, sharing and deleting included, you say what it is, such as “delete this event”. Never one word.",
  pay: "Also for paying and buying, you say what it is, such as “pay this invoice”.",
};

/** Which keys the owner holds to talk, and whether they can speak over the answer. */
export function TalkSettings() {
  const { own, choose } = useChoices();
  const inPage = usePreference("talk-keys");
  const over = usePreference("talk-over");
  const handsFree = usePreference("talk-hands-free");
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
        label={handsFree === "on" ? "Keys to talk" : "Hold to talk"}
        description={
          isTaken
            ? "Another program uses these keys. Choose others."
            : `${handsFree === "on" ? "Press once to start, and once more to end." : "What you said goes to the open chat at once. Press Esc to take it back."} ${canEverywhere ? "Works in every program." : "Works while this page is in front."}`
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
        icon={<AudioLines />}
        label="Keep listening"
        description="A conversation goes on: pause and your bot answers, then it listens again. It ends by itself after a minute of silence. Off, you hold the keys while you speak."
        checked={handsFree === "on"}
        onCheckedChange={(on) => setPreference("talk-hands-free", on ? "on" : "off")}
      />
      <SettingsSwitchRow
        icon={<Speech />}
        label="Speak over an answer"
        description="The microphone also listens while a bot answers you aloud, so that you can cut it short or say stop. Noise can interrupt the answer. Nothing said then is sent or approved."
        checked={over === "on"}
        onCheckedChange={(on) => setPreference("talk-over", on ? "on" : "off")}
      />
      <ApprovalsRow />
    </SettingsGroup>
  );
}

function ApprovalsRow() {
  const id = useId();
  const upTo = useVoice().data?.approvals;
  const save = useSave((next: (typeof LIMITS)[number]["value"]) =>
    api.voice.setApprovals({ upTo: next }),
  );
  if (!upTo) return null;
  return (
    <SettingsRow
      icon={<ShieldCheck />}
      label="Approve by voice"
      labelFor={id}
      description={
        save.error
          ? errorText(save.error, "This was not saved.")
          : `${MEANS[upTo]} Only for what you asked aloud, and for more than small things only while you hold the keys.`
      }
      control={
        <OptionSelect
          id={id}
          className="w-40"
          value={upTo}
          options={LIMITS}
          onValueChange={(next) => save.mutate(next)}
        />
      }
    />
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
