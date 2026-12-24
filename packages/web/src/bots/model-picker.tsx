import { Check, ChevronDown } from "lucide-react";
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
              options={providers.map(({ engine }) => ({
                value: engine,
                label: providerName(engine),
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
            <span className="text-destructive">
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
          <Button
            id={id}
            variant="outline"
            className="w-44 justify-between border-input font-normal dark:bg-input/30"
          >
            <span className="truncate">{current ?? placeholder}</span>
            <ChevronDown className="text-muted-foreground" />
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
                  keywords={[option.label]}
                  onSelect={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                >
                  <span className="truncate">{option.label}</span>
                  {option.value === value ? <Check className="ml-auto" /> : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
