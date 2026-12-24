// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { useRef, useState } from "react";
import { api, errorText, useEngines, useSave } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import { BotAvatar, randomLook, writeLook } from "./avatar.tsx";
import { LookPicker } from "./look-picker.tsx";
import { DEFAULT_MODEL } from "./models.ts";

export function CreateBotDialog({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (threadId: string) => void;
}) {
  const [name, setName] = useState("");
  const [look, setLook] = useState(randomLook);
  const input = useRef<HTMLInputElement>(null);
  const engines = useEngines();
  const engine =
    engines.data?.find(({ state }) => state === "ready")?.engine ?? engines.data?.[0]?.engine;
  const create = useSave(
    async () => {
      const bot = await api.bots.create({
        name: name.trim(),
        avatar: writeLook(look),
        engine: engine ?? "claude",
        model: DEFAULT_MODEL,
      });
      return api.threads.create({ title: name.trim(), botIds: [bot.id] });
    },
    ({ id }) => onCreated(id),
  );
  return (
    <Dialog open onOpenChange={(open) => !open && !create.isPending && onCancel()}>
      <DialogContent
        showCloseButton={false}
        initialFocus={input}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
      >
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) create.mutate(undefined);
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-center">New bot</DialogTitle>
          </DialogHeader>
          <div className="flex justify-center py-2">
            {/* The key makes a newly picked character pop up. */}
            <BotAvatar key={look.kind} look={look} size={96} />
          </div>
          <Input
            ref={input}
            aria-label="Name"
            placeholder="Name your bot"
            maxLength={40}
            disabled={create.isPending}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="text-center"
          />
          {create.isError ? (
            <p role="alert" className="text-body-sm text-destructive">
              {errorText(
                create.error,
                "Could not create the bot. Names can use letters, numbers and spaces.",
              )}
            </p>
          ) : null}
          <LookPicker value={look} onChange={setLook} />
          <DialogFooter>
            <Button type="button" variant="outline" disabled={create.isPending} onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || create.isPending}>
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
