import { mac } from "../lib/keys.ts";
import { SettingsGroup, SettingsRow } from "./rows.tsx";

export const MOD = mac ? "⌘" : "Ctrl";
export const SHIFT = mac ? "⇧" : "Shift";
const ALT = mac ? "⌥" : "Alt";

const GROUPS = [
  {
    title: "Everywhere",
    keys: [
      { label: "Search chats, messages and settings", keys: [MOD, "K"] },
      { label: "Fold or unfold the chat list", keys: [MOD, "B"] },
      { label: "New chat with the same bot", keys: [MOD, SHIFT, "O"] },
      { label: "Open one of the first nine chats", keys: [MOD, "1–9"] },
      { label: "Previous or next chat", keys: [ALT, "↑↓"] },
      { label: "Write a message", keys: [MOD, "J"] },
      { label: "Bot details", keys: [MOD, SHIFT, "D"] },
      { label: "Live work", keys: [MOD, SHIFT, "L"] },
      { label: "Skills", keys: [MOD, SHIFT, "S"] },
      { label: "Activity", keys: [MOD, SHIFT, "A"] },
      { label: "Open settings", keys: [MOD, ","] },
      { label: "Show this list", keys: [MOD, "/"] },
    ],
  },
  {
    title: "In a chat",
    keys: [
      { label: "New line", keys: [SHIFT, "Enter"] },
      { label: "Mention a bot in a group", keys: ["@"] },
      { label: "Stop a reply", keys: ["Esc"] },
      { label: "Deny, with the keyboard on an approval card", keys: ["Esc"] },
    ],
  },
];

export function Shortcuts() {
  return GROUPS.map(({ title, keys }) => (
    <SettingsGroup key={title} title={title}>
      {keys.map(({ label, keys: names }) => (
        <SettingsRow
          key={label}
          label={label}
          control={
            <span className="flex gap-1">
              {names.map((name) => (
                <kbd
                  key={name}
                  className="grid h-6 min-w-6 place-items-center rounded-md border-[0.5px] border-ink/10 bg-ink/[0.06] px-1.5 font-sans text-label text-ink-secondary"
                >
                  {name}
                </kbd>
              ))}
            </span>
          }
        />
      ))}
    </SettingsGroup>
  ));
}
