// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useRef, useState } from "react";
import { api, errorText, useEngines, useModels, useSave } from "../lib/api.ts";
import { PROVIDERS, startingEngine } from "../lib/providers.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import { BotAvatar, randomLook, writeLook } from "./avatar.tsx";
import { LookPicker } from "./look-picker.tsx";
import { type ModelChoice, ModelPicker } from "./model-picker.tsx";
import type { ReadyBot } from "./ready-bots.ts";

export function CreateBotDialog({
  ready,
  onCancel,
  onCreated,
}: {
  /** One of our suggestions to start from. */
  ready?: ReadyBot | undefined;
  onCancel: () => void;
  onCreated: (threadId: string) => void;
}) {
  const [name, setName] = useState(ready?.name ?? "");
  const [look, setLook] = useState(() => ready?.look ?? randomLook());
  const input = useRef<HTMLInputElement>(null);
  const engines = useEngines();
  const [picked, setPicked] = useState<ModelChoice | null>(null);
  const engine = picked?.engine ?? startingEngine(engines.data) ?? "claude";
  const models = useModels(engine);
  // The first choice of a plan or of the owner's own server costs nothing extra. A key is billed by use, so its owner picks.
  const isFree = PROVIDERS[engine]?.cli || engine === "local";
  const model = picked?.model ?? (isFree ? (models.data?.[0]?.id ?? null) : null);
  const choices = engines.data?.filter(({ state }) => state === "ready").length ?? 0;
  const create = useSave(
    async () => {
      if (!model) throw new Error("No model is chosen.");
      const bot = await api.bots.create({
        name: name.trim(),
        avatar: writeLook(look),
        ...(ready && { role: ready.role }),
        engine,
        model,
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
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto bg-app sm:max-w-[440px]"
      >
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) create.mutate(undefined);
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-center">{ready ? ready.job : "New bot"}</DialogTitle>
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
            className="text-center text-body-lg"
          />
          {create.isError ? (
            <p role="alert" className="text-body-sm text-danger">
              {errorText(
                create.error,
                "Could not create the bot. Names can use letters, numbers and spaces.",
              )}
            </p>
          ) : null}
          <LookPicker value={look} onChange={setLook} />
          {choices > 1 || !PROVIDERS[engine]?.cli ? (
            <ModelPicker value={{ engine, model }} onChange={setPicked} />
          ) : null}
          {ready ? (
            <p className="rounded-xl bg-ink/[0.04] px-3.5 py-2.5 text-body-sm text-ink-secondary">
              {ready.role} <span className="text-ink-tertiary">You can change this later.</span>
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={create.isPending} onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || !model || create.isPending}>
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
