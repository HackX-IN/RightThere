import { useSyncExternalStore } from "react";
import { desktop } from "./desktop.ts";

/** Choices for this device only. `public/theme.js` applies the first two before the first paint. */
interface Preferences {
  theme: "system" | "light" | "dark";
  motion: "system" | "off";
  send: "enter" | "ctrl-enter";
  notify: "on" | "off";
  sound: "on" | "off";
  suggestions: "on" | "off";
}

const DEFAULTS: Preferences = {
  theme: "system",
  motion: "system",
  send: "enter",
  // The installed app may show these at once. A browser asks first, so there the owner starts it.
  notify: desktop ? "on" : "off",
  sound: "off",
  suggestions: "on",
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
  );
}
