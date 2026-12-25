import { type ComponentType, useEffect, useState } from "react";

/** A part of the app that the first screen does not need, loaded from its own file. */
export interface Part<Props extends object> {
  id: number;
  loaded: ComponentType<Props> | undefined;
  load: () => Promise<void>;
}

const parts: Part<never>[] = [];

export function lazyPart<Props extends object>(
  fetchPart: () => Promise<ComponentType<Props>>,
): Part<Props> {
  let loading: Promise<void> | undefined;
  const part: Part<Props> = {
    id: parts.length,
    loaded: undefined,
    load: () => {
      loading ??= fetchPart().then(
        (component) => {
          part.loaded = component;
        },
        (error) => {
          loading = undefined;
          throw error;
        },
      );
      return loading;
    },
  };
  parts.push(part as unknown as Part<never>);
  return part;
}

/**
 * Shows a part. Unlike `React.lazy`, one that was loaded before shows at once, without an empty
 * moment, and one that could not be loaded is tried again.
 */
export function Lazy<Props extends object>(props: { part: Part<Props> } & Props) {
  // Two parts that take turns at one place must not get each other's state.
  return <Loaded key={props.part.id} {...props} />;
}

function Loaded<Props extends object>({ part, ...props }: { part: Part<Props> } & Props) {
  const [Shown, setShown] = useState(() => part.loaded);
  useEffect(() => {
    if (Shown) return;
    let stopped = false;
    void (async () => {
      for (let tries = 1; !stopped; tries++) {
        try {
          await part.load();
          if (!stopped) setShown(() => part.loaded);
          return;
        } catch {
          // An updated server no longer has the files of this older page.
          if (tries > 1 && (await isServerUp()) && !stopped) return location.reload();
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
    })();
    return () => {
      stopped = true;
    };
  }, [part, Shown]);
  return Shown ? <Shown {...(props as unknown as Props)} /> : null;
}

/** Loads every part, one after another, so that opening one later does not wait. */
export async function loadParts(): Promise<void> {
  for (const part of parts) await part.load().catch(() => {});
}

const isServerUp = () =>
  fetch("/", { method: "HEAD", cache: "no-store" }).then(
    ({ ok }) => ok,
    () => false,
  );
