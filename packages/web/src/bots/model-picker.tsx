import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { errorText, useEngines, useModels } from "../lib/api.ts";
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

/** From here on, a list of models can be searched. */
export const SEARCH_FROM = 12;

const AUTOMATIC = "automatic";
const EFFORTS: Record<string, string> = { xhigh: "Extra" };
export const effortName = (effort: string) =>
  EFFORTS[effort] ?? effort.charAt(0).toUpperCase() + effort.slice(1);

export interface ModelChoice {
  engine: string;
  /** null until the owner picks one: which model a bot bills is never our guess. */
  model: string | null;
  /** null leaves it to the provider. Left out, the page does not offer it. */
  effort?: string | null;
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
  const effortId = useId();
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
  const efforts = loaded.find(({ id }) => id === value.model)?.efforts ?? [];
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
      {value.effort !== undefined && efforts.length > 0 ? (
        <SettingsRow
          label="Effort"
          labelFor={effortId}
          control={
            <OptionSelect
              id={effortId}
              className="w-44"
              value={value.effort ?? AUTOMATIC}
              options={[AUTOMATIC, ...efforts].map((one) => ({
                value: one,
                label: effortName(one),
              }))}
              onValueChange={(effort) =>
                onChange({ ...value, effort: effort === AUTOMATIC ? null : effort })
              }
            />
          }
        />
      ) : null}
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
