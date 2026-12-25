import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import {
  api,
  type Bot,
  errorText,
  useConnectedModels,
  useEngines,
  useModels,
  useSave,
} from "../lib/api.ts";
import { providerName } from "../lib/providers.ts";
import { SettingsGroup, SettingsRow } from "../settings/rows.tsx";
import { Button } from "../ui/button.tsx";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../ui/command.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx";

const SEARCH_FROM = 12;

export interface ModelChoice {
  engine: string;
  /** null until the owner picks one: which model a bot bills is never our guess. */
  model: string | null;
}

export function ModelPicker({
  value,
  onChange,
}: {
  value: ModelChoice;
  onChange: (choice: ModelChoice) => void;
}) {
  const engines = useEngines();
  const models = useModels(value.engine);
  const engineId = useId();
  const modelId = useId();
  const providers = (engines.data ?? []).filter(
    ({ engine, state }) => state === "ready" || engine === value.engine,
  );
  const loaded = models.data ?? [];
  const known = value.model === null || loaded.some(({ id }) => id === value.model);
  const options = [
    ...loaded.map(({ id, label }) => ({ value: id, label })),
    ...(known || value.model === null ? [] : [{ value: value.model, label: value.model }]),
  ];
  const pick = (model: string) => onChange({ engine: value.engine, model });
  const placeholder = models.isPending ? "Loading…" : "Choose a model";
  return (
    <SettingsGroup>
      {providers.length > 1 ? (
        <SettingsRow
          label="Provider"
          labelFor={engineId}
          control={
            <OptionSelect
              id={engineId}
              className="w-44"
              value={value.engine}
              options={providers.map(({ engine, state }) => ({
                value: engine,
                label: `${providerName(engine)}${state === "ready" ? "" : ", not connected"}`,
              }))}
              onValueChange={(engine) =>
                engine === value.engine ? undefined : onChange({ engine, model: null })
              }
            />
          }
        />
      ) : null}
      <SettingsRow
        label="Model"
        labelFor={modelId}
        description={
          models.isError ? (
            <span className="text-danger">
              {errorText(models.error, "Could not load the models.")}
            </span>
          ) : undefined
        }
        control={
          options.length > SEARCH_FROM ? (
            <SearchSelect
              id={modelId}
              value={value.model}
              options={options}
              placeholder={placeholder}
              onChange={pick}
            />
          ) : (
            <OptionSelect
              id={modelId}
              className="w-44"
              value={value.model}
              options={options}
              placeholder={placeholder}
              onValueChange={pick}
            />
          )
        }
      />
    </SettingsGroup>
  );
}

function SearchSelect({
  id,
  value,
  options,
  placeholder,
  onChange,
}: {
  id: string;
  value: string | null;
  options: { value: string; label: string }[];
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.value === value)?.label;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button id={id} variant="outline" className="w-44 justify-between font-normal">
            <span className="truncate">{current ?? placeholder}</span>
            <ChevronDown className="text-ink-secondary" />
          </Button>
        }
      />
      <PopoverContent align="end" className="w-80 p-0">
        <Command>
          <CommandInput autoFocus placeholder="Search models" />
          <CommandList>
            <CommandEmpty>No model found.</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.value}
                  data-checked={option.value === value}
                  keywords={[option.label]}
                  onSelect={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                >
                  <span className="truncate">{option.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** The model of a bot, at the top of its chat: everything the connected providers offer. */
export function ModelMenu({ bot }: { bot: Bot }) {
  const [open, setOpen] = useState(false);
  const engines = useEngines();
  const connected = useConnectedModels();
  const own = useModels(bot.engine);
  const save = useSave((choice: { engine: string; model: string }) =>
    api.bots.update({ id: bot.id, ...choice }),
  );
  const label = own.data?.find(({ id }) => id === bot.model)?.label ?? bot.model;
  const isLost = engines.isSuccess && !connected.some(({ engine }) => engine === bot.engine);
  const count = connected.reduce((sum, { data }) => sum + (data?.length ?? 0), 0);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            className="max-w-52 min-w-0 gap-1.5 font-normal max-md:hidden"
            aria-label={`Model: ${label}${isLost ? ", not connected" : ""}`}
          >
            {isLost ? <span className="size-2 shrink-0 rounded-full bg-warning" /> : null}
            <span className="truncate">{label}</span>
            <ChevronDown className="size-3 text-ink-tertiary" />
          </Button>
        }
      />
      <PopoverContent align="end" className="w-80 p-0">
        <Command>
          {count > SEARCH_FROM ? <CommandInput autoFocus placeholder="Search models" /> : null}
          {isLost ? (
            <p className="px-4 pt-3 pb-1 text-body-sm text-ink-secondary">
              {providerName(bot.engine)} is not connected.{" "}
              {count > 0 ? "Pick another model or connect it" : "Connect it"} in Settings, Models.
            </p>
          ) : null}
          <CommandList>
            {count > 0 || !isLost ? (
              <CommandEmpty>
                {engines.isPending || connected.some(({ isPending }) => isPending)
                  ? "Loading…"
                  : "No model found."}
              </CommandEmpty>
            ) : null}
            {connected.map(({ engine, data, isError }) =>
              data?.length || isError ? (
                <CommandGroup key={engine} heading={providerName(engine)}>
                  {isError ? (
                    <p className="px-2 py-1.5 text-body-sm text-danger">
                      Could not load the models.
                    </p>
                  ) : null}
                  {data?.map(({ id, label: name, hint }) => (
                    <CommandItem
                      key={id}
                      value={`${engine} ${id}`}
                      data-checked={engine === bot.engine && id === bot.model}
                      keywords={[name, providerName(engine)]}
                      onSelect={() => {
                        save.mutate({ engine, model: id });
                        setOpen(false);
                      }}
                    >
                      <span className="min-w-0">
                        <span className="block truncate">{name}</span>
                        {hint ? (
                          <span className="block truncate text-label text-ink-secondary">
                            {hint}
                          </span>
                        ) : null}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null,
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
