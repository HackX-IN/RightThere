import { ChevronDown } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { errorText, useEngines, useModels } from "../lib/api.ts";
import { providerName } from "../lib/providers.ts";
import { SettingsGroup } from "../settings/rows.tsx";
import { Button } from "../ui/button.tsx";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../ui/command.tsx";
import { EngineLogo } from "../ui/engine-logo.tsx";
import { Label } from "../ui/label.tsx";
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
  const efforts = loaded.find(({ id }) => id === value.model)?.efforts ?? [];
  const placeholder = models.isPending ? "Loading…" : "Choose a model";
  return (
    <SettingsGroup>
      {providers.length > 1 ? (
        <Choices
          label="Provider"
          value={value.engine}
          options={providers.map(({ engine, state }) => ({
            value: engine,
            label: `${providerName(engine)}${state === "ready" ? "" : ", not connected"}`,
            icon: <EngineLogo engine={engine} className="size-[18px] shrink-0" />,
          }))}
          onChange={(engine) =>
            engine === value.engine ? undefined : onChange({ engine, model: null })
          }
        />
      ) : null}
      <div className="space-y-2 p-3">
        <Label htmlFor={modelId} id={`${modelId}-label`} className={CAPTION}>
          Model
        </Label>
        {options.length > SEARCH_FROM ? (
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
            className="w-full"
            value={value.model}
            options={options}
            placeholder={placeholder}
            onValueChange={pick}
          />
        )}
        {models.isError ? (
          <p role="alert" className="text-label text-danger">
            {errorText(models.error, "Could not load the models.")}
          </p>
        ) : null}
      </div>
      {value.effort !== undefined && efforts.length > 0 ? (
        <EffortSlider
          efforts={efforts}
          value={value.effort}
          onChange={(effort) => onChange({ ...value, effort })}
        />
      ) : null}
    </SettingsGroup>
  );
}

const CAPTION = "block text-label font-medium text-ink-tertiary";

/** A few choices, all in sight: one press instead of opening a list. */
function Choices({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string; icon?: ReactNode }[];
  onChange: (value: string) => void;
}) {
  const name = useId();
  return (
    <fieldset className="min-w-0 p-3">
      <legend className={`${CAPTION} float-left mb-2 w-full`}>{label}</legend>
      <div
        className="clear-both grid gap-1 rounded-2xl bg-ink/[0.04] p-1"
        style={{ gridTemplateColumns: `repeat(${Math.min(options.length, 3)}, minmax(0, 1fr))` }}
      >
        {options.map((option) => (
          <label
            key={option.value}
            title={option.label}
            className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl px-1.5 text-center text-label text-ink-secondary transition-colors duration-150 hover:text-ink has-checked:bg-ink/[0.11] has-checked:font-medium has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-focus motion-reduce:transition-none ${option.icon ? "min-h-14 py-2" : "min-h-8"}`}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.icon}
            <span className="w-full truncate">{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** From "Auto", which leaves it to the provider, to the most this model offers. */
function EffortSlider({
  efforts,
  value,
  onChange,
}: {
  efforts: string[];
  value: string | null;
  onChange: (effort: string | null) => void;
}) {
  const id = useId();
  const steps = [AUTOMATIC, ...efforts];
  const saved = Math.max(0, steps.indexOf(value ?? AUTOMATIC));
  // Held here while the thumb moves, so only where it is let go gets saved.
  const [moving, setMoving] = useState<number | null>(null);
  const at = moving ?? saved;
  const name = (step: string) => (step === AUTOMATIC ? "Auto" : effortName(step));
  const commit = () => {
    if (moving === null) return;
    setMoving(null);
    const step = steps[moving];
    if (moving !== saved && step) onChange(step === AUTOMATIC ? null : step);
  };
  return (
    <div className="p-3">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <Label htmlFor={id} className={CAPTION}>
          Effort
        </Label>
        <span aria-hidden="true" className="text-body-sm font-medium">
          {name(steps[at] ?? AUTOMATIC)}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={steps.length - 1}
        step={1}
        value={at}
        aria-valuetext={name(steps[at] ?? AUTOMATIC)}
        onChange={(event) => setMoving(Number(event.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="h-6 w-full cursor-pointer accent-ink focus-visible:outline-2 focus-visible:outline-focus"
      />
      <div aria-hidden="true" className="flex justify-between text-label text-ink-tertiary">
        <span>{name(steps[0] ?? AUTOMATIC)}</span>
        <span>{name(steps.at(-1) ?? AUTOMATIC)}</span>
      </div>
    </div>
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
          <Button id={id} variant="outline" className="w-full justify-between font-normal">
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
