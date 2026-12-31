import { useState } from "react";
import { accessKey, isSignedOut, queryClient, useBots } from "./lib/api.ts";
import { desktop, onThisComputer } from "./lib/desktop.ts";
import { Lazy, lazyPart } from "./lib/lazy-part.tsx";
import { Shell } from "./shell/shell.tsx";
import { SignIn } from "./shell/sign-in.tsx";
import { WindowStrip } from "./shell/window-buttons.tsx";
import { Button } from "./ui/button.tsx";
import { Loader } from "./ui/loader.tsx";

const Onboarding = lazyPart(async () => (await import("./shell/onboarding.tsx")).Onboarding);

const WindowTalk = lazyPart(async () => (await import("./voice/talk-panel.tsx")).WindowTalk);

/** The small window of the desktop app for talking shows only that. */
export const isTalkWindow = desktop?.onTalk !== undefined && location.search === "?talk";

export function App() {
  if (isTalkWindow) return <Lazy part={WindowTalk} />;
  return <Page />;
}

function Page() {
  const [signedIn, setSignedIn] = useState(() => accessKey.get() !== null);
  return signedIn ? (
    <Main onSignedOut={() => setSignedIn(false)} />
  ) : (
    <SignIn onDone={() => setSignedIn(true)} />
  );
}

function Main({ onSignedOut }: { onSignedOut: () => void }) {
  const bots = useBots();
  const signOut = () => {
    accessKey.clear();
    queryClient.clear();
    onSignedOut();
  };
  if (isSignedOut(bots.error)) return <SignIn onDone={() => void bots.refetch()} expired />;
  if (bots.data) {
    return bots.data.length === 0 ? (
      <Lazy part={Onboarding} />
    ) : (
      <Shell bots={bots.data} onSignOut={signOut} />
    );
  }
  return (
    <main className="grid h-full place-items-center p-6 text-center">
      <WindowStrip />
      {bots.isError ? (
        <div>
          <h1 className="text-heading2 font-medium">Can't reach RightThere</h1>
          <p className="mt-2 text-body text-muted-foreground">
            {onThisComputer
              ? "Check that it is running on this computer."
              : "Check that your server is running."}
          </p>
          <Button className="mt-5" onClick={() => void bots.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <Loader />
      )}
    </main>
  );
}
