// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useState } from "react";
import { BotAvatar } from "../bots/avatar.tsx";
import { accessKey, api, isSignedOut, useSave } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import { Label } from "../ui/label.tsx";
import { WindowStrip } from "./window-buttons.tsx";

export function SignIn({ onDone, expired = false }: { onDone: () => void; expired?: boolean }) {
  const [key, setKey] = useState("");
  const signIn = useSave(async () => {
    accessKey.set(key.trim());
    try {
      await api.bots.list();
      await desktop?.saveKey(key.trim());
    } catch (error) {
      accessKey.clear();
      throw error;
    }
  }, onDone);
  return (
    <main className="grid h-full place-items-center overflow-y-auto bg-panel p-6 pt-14">
      <WindowStrip />
      <form
        className="flex w-full max-w-[400px] animate-rise flex-col items-center rounded-2xl border-[0.5px] border-ink/10 bg-app p-6 shadow-2xl"
        onSubmit={(event) => {
          event.preventDefault();
          if (key.trim()) signIn.mutate(undefined);
        }}
      >
        <BotAvatar look={{ kind: "sprout", color: "#19c2a5" }} size={76} />
        <h1 className="mt-4 text-center text-heading3 font-semibold">Welcome back</h1>
        <p className="mt-1.5 text-center text-body-sm text-ink-secondary">
          {expired
            ? "This key no longer works. Enter the current one."
            : "Your bots are on this computer. Enter your access key to open them."}
        </p>
        <Label htmlFor="access-key" className="mt-6 self-start">
          Access key
        </Label>
        <Input
          id="access-key"
          type="password"
          size="lg"
          className="mt-2"
          autoFocus
          autoComplete="off"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          aria-describedby="access-key-help"
        />
        <p id="access-key-help" className="mt-2 self-start text-body-sm text-ink-secondary">
          It is in the file <code>access-token</code>, inside the <code>.rightthere</code> folder of
          your user folder.
        </p>
        {signIn.isError ? (
          <p role="alert" className="mt-3 self-start text-body text-danger">
            {isSignedOut(signIn.error)
              ? "That key is not right."
              : "Can't reach RightThere. Check that it is running."}
          </p>
        ) : null}
        <Button
          type="submit"
          size="lg"
          className="mt-5 w-full"
          disabled={!key.trim() || signIn.isPending}
        >
          Continue
        </Button>
      </form>
    </main>
  );
}
