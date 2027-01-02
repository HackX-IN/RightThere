import { useSyncExternalStore } from "react";
import { desktop } from "./desktop.ts";

/** Choices for this device only. `public/theme.js` applies the first two before the first paint. */
interface Preferences {
  theme: "system" | "light" | "dark";
  motion: "system" | "off";
  send: "enter" | "ctrl-enter";
  /** Notifications of the system, while the window is away. */
  notify: "on" | "off";
  /** Leaves out what bots and other people wrote, because a locked screen can show it. */
  discreet: "on" | "off";
  "tell-approval": "on" | "off";
  "tell-reply": "on" | "off";
  "tell-task": "on" | "off";
  "tell-meeting": "on" | "off";
  "tell-problem": "on" | "off";
  sound: "on" | "off";
  /** A bell when a schedule has written something, and the bot saying it. */
  "reminder-sound": "on" | "off";
  "reminder-voice": "on" | "off";
  suggestions: "on" | "off";
  /** "plain" shows the first letter of a bot's name instead of its character. */
  avatars: "characters" | "plain";
  /** The keys to talk with in a browser, or "". The desktop app keeps its own. */
  "talk-keys": string;
  /** The microphone listens while a bot speaks to the owner, so that they can cut it short. */
  "talk-over": "on" | "off";
  /** One press starts a conversation that goes on. "off": the keys are held while speaking. */
  "talk-hands-free": "on" | "off";
  /** The chat that was open last, for the talk window of the desktop app. */
  "talk-chat": string;
}

const DEFAULTS: Preferences = {
  theme: "system",
  motion: "system",
  send: "enter",
  // The installed app may show these at once. A browser asks first, so there the owner starts it.
  notify: desktop ? "on" : "off",
  discreet: "off",
  "tell-approval": "on",
  "tell-reply": "on",
  "tell-task": "on",
  "tell-meeting": "on",
  "tell-problem": "on",
  sound: "off",
  "reminder-sound": "on",
  "reminder-voice": "off",
  suggestions: "on",
  avatars: "characters",
  "talk-keys": "",
  "talk-over": "off",
  "talk-hands-free": "on",
  "talk-chat": "",
};

const listeners = new Set<() => void>();

export function preference<Name extends keyof Preferences>(name: Name): Preferences[Name] {
  return (localStorage.getItem(name) as Preferences[Name] | null) ?? DEFAULTS[name];
}

export function setPreference<Name extends keyof Preferences>(
  name: Name,
  value: Preferences[Name],
): void {
  if (value === DEFAULTS[name]) localStorage.removeItem(name);
  else localStorage.setItem(name, value);
  dispatchEvent(new Event("preferences"));
  for (const listener of listeners) listener();
}

export function usePreference<Name extends keyof Preferences>(name: Name): Preferences[Name] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => preference(name),
    // The website draws our bots without a browser.
    () => DEFAULTS[name],
  );
}
