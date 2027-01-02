// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { ORPCError } from "@orpc/client";
import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import {
  api,
  enginesNow,
  errorText,
  modelsOf,
  queryClient,
  useBots,
  useEngines,
  useModels,
  useSave,
} from "../lib/api.ts";
import { NAME } from "../lib/names.ts";
import { PROVIDERS, startingEngine } from "../lib/providers.ts";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Form, FormField, FormPart, PlainForms } from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { BotAvatar, randomLook, writeLook } from "./avatar.tsx";
import { LookPicker } from "./look-picker.tsx";
import { type ModelChoice, ModelPicker } from "./model-picker.tsx";
import { READY_BOTS, type ReadyBot } from "./ready-bots.ts";

export function CreateBotDialog({
  ready: suggested,
  onCancel,
  onCreated,
}: {
  /** One of our suggestions to start from. */
  ready?: ReadyBot | undefined;
  onCancel: () => void;
  onCreated: (threadId: string) => void;
}) {
  const [ready, setReady] = useState(suggested);
  const [name, setName] = useState(ready?.name ?? "");
  const [look, setLook] = useState(() => ready?.look ?? randomLook());
  const input = useRef<HTMLInputElement>(null);
  const startFrom = (next: ReadyBot | undefined) => {
    setReady(next);
    // A name that the owner typed stays.
    if (!name.trim() || name === ready?.name) setName(next?.name ?? "");
    setLook(next?.look ?? randomLook());
  };
  const engines = useEngines();
  const [picked, setPicked] = useState<ModelChoice | null>(null);
  // A new teammate thinks with what the last one does, so a choice like the light model sticks.
  const last = useBots().data?.at(-1);
  const usual =
    picked ??
    (engines.data?.some(({ engine, state }) => engine === last?.engine && state === "ready")
      ? last
      : undefined);
  const engine = usual?.engine ?? startingEngine(engines.data) ?? "claude";
  const models = useModels(engine);
  const model = usual?.model ?? (isFree(engine) ? (models.data?.[0]?.id ?? null) : null);
  const loading = !usual && (engines.isPending || (isFree(engine) && models.isPending));
  const choices = engines.data?.filter(({ state }) => state === "ready").length ?? 0;
  const create = useSave(
    async () => {
      const chosen = model && !loading ? { engine, model } : await firstChoice();
      const bot = await api.bots.create({
        name: name.trim(),
        avatar: writeLook(look),
        ...(ready && { role: ready.role }),
        ...chosen,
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
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto bg-app sm:max-w-[800px]"
      >
        <DialogHeader className="gap-0.5">
          <DialogTitle>New bot</DialogTitle>
          <DialogDescription>
            A teammate with its own memory, tools and way of working. You can change all of it
            later.
          </DialogDescription>
        </DialogHeader>
        <PlainForms value={true}>
          <Form
            start={false}
            save={create}
            submit="Create"
            problem={
              create.isError && errorText(create.error, "Could not create the bot. Try again.")
            }
            onSubmit={() => create.mutate(undefined)}
            onCancel={onCancel}
          >
            <FormPart>
              <fieldset className="mb-3 flex flex-wrap gap-1.5">
                <legend className="mb-1.5 text-label font-medium text-ink-secondary">
                  Start from
                </legend>
                {[...READY_BOTS, undefined].map((one) => (
                  <button
                    key={one?.name ?? "own"}
                    type="button"
                    aria-pressed={ready?.name === one?.name}
                    onClick={() => startFrom(one)}
                    className="press flex min-h-9 items-center gap-1.5 rounded-full bg-ink/[0.05] py-1 pr-3 pl-1.5 text-body-sm text-ink-secondary outline-none hover:bg-ink/[0.08] focus-visible:outline-2 focus-visible:outline-focus aria-pressed:bg-ink/[0.12] aria-pressed:text-ink"
                  >
                    {one ? (
                      <BotAvatar look={{ ...one.look, name: one.name }} size={24} />
                    ) : (
                      <Plus aria-hidden="true" className="ml-1 size-4" />
                    )}
                    {one?.job ?? "Your own idea"}
                  </button>
                ))}
              </fieldset>
              <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
                {/* Who the bot is on one side, how it looks on the other, both of one height. */}
                <div className="flex min-w-0 flex-col gap-4">
                  {/* A soft light in the bot's own colour, so the picture stands on something. */}
                  <div
                    className="settings-card flex min-h-36 flex-1 flex-col items-center justify-center gap-3 rounded-2xl bg-menu p-4"
                    style={{
                      backgroundImage: `radial-gradient(70% 60% at 50% 45%, color-mix(in srgb, ${look.color} 28%, transparent), transparent)`,
                    }}
                  >
                    {/* The key makes a newly picked character pop up. */}
                    <BotAvatar key={look.kind} look={{ ...look, name }} size={96} />
                    <p
                      aria-hidden="true"
                      className="max-w-full truncate text-body-lg font-semibold text-ink"
                    >
                      {name.trim() || "Your new bot"}
                    </p>
                  </div>
                  <FormField
                    label="Name"
                    missing={!name.trim() && "Give your bot a name."}
                    problem={
                      !NAME.test(name.trim()) && "Use letters, numbers, spaces and . _ ' - only."
                    }
                  >
                    {(control) => (
                      <Input
                        {...control}
                        ref={input}
                        autoComplete="off"
                        placeholder="Name your bot"
                        maxLength={40}
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                      />
                    )}
                  </FormField>
                  {choices > 1 || !PROVIDERS[engine]?.cli ? (
                    <FormField
                      label="Thinks with"
                      missing={!model && !loading && "Choose a model."}
                    >
                      <ModelPicker value={{ engine, model }} onChange={setPicked} />
                    </FormField>
                  ) : null}
                </div>
                <div className="settings-card min-w-0 rounded-2xl bg-menu p-3">
                  <LookPicker value={look} onChange={setLook} />
                </div>
              </div>
            </FormPart>
          </Form>
        </PlainForms>
      </DialogContent>
    </Dialog>
  );
}

/** The first choice of a plan or of the owner's own server costs nothing extra. A key is billed by use, so its owner picks. */
const isFree = (engine: string) => PROVIDERS[engine]?.cli || engine === "local";

/** For an owner who was faster than the list of models. */
async function firstChoice() {
  const engine = startingEngine(await queryClient.ensureQueryData(enginesNow)) ?? "claude";
  const [first] = isFree(engine) ? await queryClient.ensureQueryData(modelsOf(engine)) : [];
  if (!first) throw new ORPCError("CONFLICT", { message: "Choose a model first." });
  return { engine, model: first.id };
}
