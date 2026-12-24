import { useSyncExternalStore } from "react";

const PREFIX = "#/chat/";

/** The open chat is part of the address, so reloading and the back button keep working. */
export function useOpenThreadId(): string | null {
  const hash = useSyncExternalStore(
    (listener) => {
      addEventListener("hashchange", listener);
      return () => removeEventListener("hashchange", listener);
    },
    () => location.hash,
  );
  return hash.startsWith(PREFIX) ? hash.slice(PREFIX.length) : null;
}

export function openThread(id: string | null): void {
  location.hash = id ? `${PREFIX}${id}` : "";
}
