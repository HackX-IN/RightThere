import { useQueryClient } from "@tanstack/react-query";
import { CheckIcon, ChevronDown, TriangleAlert } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { api, type Bot, useConnectedModels, useEngines, useModels, useSave } from "../lib/api.ts";
import { providerName } from "../lib/providers.ts";
import { Button } from "../ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { EngineLogo } from "../ui/engine-logo.tsx";
import { effortName, SEARCH_FROM } from "./model-picker.tsx";

type Model = NonNullable<ReturnType<typeof useModels>["data"]>[number];
type Choice = {
  engine?: string;
  model?: string;
  effort?: string | null;
  screenModel?: string | null;
};

/** A provider can offer hundreds. More than this in one menu helps nobody: search narrows it. */
const MOST_SHOWN = 60;

/**
 * The model of a bot, at the top of its chat. The models of its own provider come first, then how
 * hard it thinks, and everything else is one step to the side.
 */
export function ModelMenu({ bot, inPanel = false }: { bot: Bot; inPanel?: boolean }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const engines = useEngines();
  const connected = useConnectedModels();
  const own = useModels(bot.engine);
  const save = useSave((choice: Choice) => api.bots.update({ id: bot.id, ...choice }));
  const current = own.data?.find(({ id }) => id === bot.model);
  const label = current?.label ?? bot.model;
  const mine = connected.find(({ engine }) => engine === bot.engine);
  const others = connected.filter(({ engine }) => engine !== bot.engine);
  const isLost = engines.isSuccess && !mine;

  const models = mine?.data ?? [];
  const isLong = models.length > SEARCH_FROM && !models.some(({ older }) => older);
  const first = models.filter(({ id, older }) => id === bot.model || (!older && !isLong));
  const more = models.filter((model) => !first.includes(model));
  const efforts = current?.efforts ?? [];

  // Its steps are chosen from pictures of the window.
  const seeing = models
    .filter(
      ({ id, accepts, tools }) =>
        id !== bot.model && accepts?.includes("image") && tools.fitsScreen,
    )
    .slice(0, MOST_SHOWN);
  const screen = models.find(({ id }) => id === bot.screenModel);

  const pick = (engine: string, model: string) => {
    if (engine !== bot.engine || model !== bot.model) {
      const next = connected.find((one) => one.engine === engine)?.data;
      const keeps = next?.find(({ id }) => id === model)?.efforts?.includes(bot.effort ?? "");
      save.mutate({ engine, model, effort: keeps ? bot.effort : null });
    }
    setOpen(false);
  };
  const byNumber = (event: KeyboardEvent<HTMLElement>) => {
    // React also reports keys from the side menus here.
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    const model = /^[1-9]$/.test(event.key) ? first[Number(event.key) - 1] : undefined;
    if (!model) return;
    event.preventDefault();
    pick(bot.engine, model.id);
  };

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // Asked again each time the list is opened. The old one stays until the answer is there.
        if (next) {
          void queryClient.invalidateQueries({ queryKey: ["engines"] });
          void queryClient.invalidateQueries({ queryKey: ["models"] });
        }
      }}
    >
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            className={`max-w-60 min-w-0 gap-1.5 font-normal ${inPanel ? "-ms-2 h-7 px-2 text-label" : "max-md:hidden"}`}
            aria-label={`Model: ${label}${isLost ? ", not connected" : ""}`}
          >
            {isLost ? (
              <span className="size-2 shrink-0 rounded-full bg-warning" />
            ) : (
              <EngineLogo
                engine={bot.engine}
                className="size-4 rounded-none bg-transparent [&_svg]:size-4"
              />
            )}
            <span className="truncate">{label}</span>
            {bot.effort ? (
              <span className="text-ink-tertiary">{effortName(bot.effort)}</span>
            ) : null}
            <ChevronDown className="size-3 text-ink-tertiary" />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-64" onKeyDown={byNumber}>
        {isLost ? (
          <Note>
            {providerName(bot.engine)} is not connected.{" "}
            {others.length > 0 ? "Pick another model or connect it" : "Connect it"} in Settings,
            Models.
          </Note>
        ) : null}
        {mine?.isPending || engines.isPending ? <Note>Loading…</Note> : null}
        {mine?.isError ? (
          <Note>Could not load the models of {providerName(bot.engine)}.</Note>
        ) : null}
        {first.map((model, at) => (
          <ModelItem
            key={model.id}
            model={model}
            isChosen={model.id === bot.model}
            number={at < 9 ? at + 1 : undefined}
            onPick={() => pick(bot.engine, model.id)}
          />
        ))}
        {efforts.length > 0 || more.length > 0 || (bot.usesScreen && seeing.length > 0) ? (
          <DropdownMenuSeparator />
        ) : null}
        {efforts.length > 0 ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              Effort
              <span className="grow text-end text-ink-tertiary">
                {effortName(bot.effort ?? "automatic")}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent side="left" className="w-72">
              <Note>
                Higher effort means more thorough answers, but takes longer and uses more of your
                allowance.
              </Note>
              {[null, ...efforts].map((effort) => (
                <DropdownMenuItem
                  key={effort}
                  aria-current={effort === bot.effort || undefined}
                  onClick={() => save.mutate({ effort })}
                >
                  {effortName(effort ?? "automatic")}
                  {effort === null ? <Tag>Recommended</Tag> : null}
                  {effort === "max" ? (
                    <Tag isWarning>
                      <TriangleAlert className="size-3" /> Uses the most
                    </Tag>
                  ) : null}
                  {effort === bot.effort ? <Check /> : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
        {bot.usesScreen && seeing.length > 0 ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              Screen steps
              <span className="grow truncate text-end text-ink-tertiary">
                {bot.screenModel ? (screen?.label ?? bot.screenModel) : "Same model"}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent side="left" className="w-72">
              <Note>
                Once you allow a window, this model looks and clicks. A smaller one uses less of
                your allowance, and makes more mistakes.
              </Note>
              {[null, ...seeing].map((model) => (
                <DropdownMenuItem
                  key={model?.id ?? ""}
                  aria-current={(model?.id ?? null) === bot.screenModel || undefined}
                  onClick={() => save.mutate({ screenModel: model?.id ?? null })}
                >
                  <span className="truncate">{model?.label ?? "Same model"}</span>
                  {(model?.id ?? null) === bot.screenModel ? <Check /> : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
        {more.length > 0 ? (
          <Side label="More models" models={more} onPick={(id) => pick(bot.engine, id)} />
        ) : null}
        {others.length > 0 && (mine || isLost) ? <DropdownMenuSeparator /> : null}
        {others.map(({ engine, data, isError, isPending }) => (
          <Side
            key={engine}
            label={providerName(engine)}
            models={data ?? []}
            empty={
              isPending
                ? "Loading…"
                : isError
                  ? "Could not load the models."
                  : "It offers no models right now."
            }
            onPick={(id) => pick(engine, id)}
          />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Side({
  label,
  models,
  empty,
  onPick,
}: {
  label: string;
  models: Model[];
  empty?: string;
  onPick: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const words = search.toLowerCase().split(/\s+/);
  const found = models.filter(({ id, label: name }) =>
    words.every((word) => `${name} ${id}`.toLowerCase().includes(word)),
  );
  return (
    <DropdownMenuSub onOpenChange={() => setSearch("")}>
      <DropdownMenuSubTrigger>
        <span className="truncate">{label}</span>
      </DropdownMenuSubTrigger>
      {/* Hundreds of models would otherwise fill the whole height of the window. */}
      <DropdownMenuSubContent
        side="left"
        className="w-64 max-h-[min(20rem,var(--available-height))]"
      >
        {models.length > SEARCH_FROM ? (
          <input
            // biome-ignore lint/a11y/noAutofocus: the menu was opened to pick from a long list
            autoFocus
            aria-label={`Search ${label}`}
            placeholder="Search models"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              // The menu would take letters as a jump to an item, and the arrows as its own.
              if (!["Escape", "ArrowDown", "ArrowUp", "Tab"].includes(event.key)) {
                event.stopPropagation();
              }
              if (event.key === "Enter" && found[0]) onPick(found[0].id);
            }}
            className="sticky -top-1.5 z-10 mb-1 h-8 w-full shrink-0 rounded-md bg-control px-2 text-body outline-none placeholder:text-placeholder"
          />
        ) : null}
        {found.length === 0 ? <Note>{models.length ? "No model found." : empty}</Note> : null}
        {found.slice(0, MOST_SHOWN).map((model) => (
          <ModelItem key={model.id} model={model} onPick={() => onPick(model.id)} />
        ))}
        {found.length > MOST_SHOWN ? (
          <Note>{found.length - MOST_SHOWN} more. Search to find them.</Note>
        ) : null}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function ModelItem({
  model,
  isChosen = false,
  number,
  onPick,
}: {
  model: Model;
  isChosen?: boolean;
  number?: number | undefined;
  onPick: () => void;
}) {
  return (
    <DropdownMenuItem
      title={[model.hint, model.tools.text].filter(Boolean).join(". ")}
      aria-current={isChosen || undefined}
      onClick={onPick}
    >
      <span className="truncate">{model.label}</span>
      {model.tools.warns ? (
        <TriangleAlert aria-label={model.tools.text} className="size-3.5 shrink-0 text-warning!" />
      ) : null}
      {isChosen ? (
        <Check />
      ) : number ? (
        <DropdownMenuShortcut aria-hidden>{number}</DropdownMenuShortcut>
      ) : null}
    </DropdownMenuItem>
  );
}

const Check = () => <CheckIcon aria-hidden className="ml-auto text-link!" />;

const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="px-2 py-1.5 text-body-sm text-ink-secondary">{children}</p>
);

const Tag = ({ isWarning, children }: { isWarning?: boolean; children: React.ReactNode }) => (
  <span
    className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-label ${
      isWarning ? "bg-warning/12 text-warning!" : "bg-ink/[0.07] text-ink-secondary"
    }`}
  >
    {children}
  </span>
);
