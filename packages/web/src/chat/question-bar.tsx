import { CircleHelp, ExternalLink } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { api, errorText, type Question, useQuestions, useSave } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import { Input } from "../ui/input.tsx";
import { Label } from "../ui/label.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { readable } from "./actions.tsx";

type Field = Extract<Question, { kind: "form" }>["fields"][number];
type Values = Record<string, string | boolean | string[]>;

/** What a connected service wants to know in the middle of an action. Only a click here answers it. */
export function QuestionBar({ threadId }: { threadId: string }) {
  const question = useQuestions().data?.find((one) => one.threadId === threadId);
  return question ? <Card key={question.id} question={question} /> : null;
}

function Card({ question }: { question: Question }) {
  const [values, setValues] = useState<Values>({});
  const answer = useSave((given: Record<string, string | number | boolean | string[]> | null) =>
    api.questions.answer({ id: question.id, values: given }),
  );
  const fields = question.kind === "form" ? question.fields : [];
  const missing = fields.some(({ name, required, type }) => {
    const value = values[name];
    // A box that was left empty is an answer too: no.
    return required && type !== "yesno" && (!value || (Array.isArray(value) && !value.length));
  });
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (missing || answer.isPending) return;
    const given = fields.flatMap(({ name, type, required }) => {
      const value = values[name] ?? (type === "yesno" && required ? false : "");
      return value === "" ? [] : [[name, type === "number" ? Number(value) : value] as const];
    });
    answer.mutate(Object.fromEntries(given));
  };
  const service = readable(question.source);
  return (
    <section
      aria-label={`A question from ${service}`}
      className="elevated mb-2 animate-msg-in rounded-2xl p-3.5 text-ink"
    >
      <form onSubmit={send}>
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink/[0.06] text-ink-secondary"
          >
            <CircleHelp className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <p role="status" className="text-body-lg leading-snug font-semibold">
              {service} {question.kind === "link" ? "wants to open a page" : "asks you something"}
            </p>
            <p className="mt-0.5 text-label text-ink-tertiary">
              {question.bot} is using “{readable(question.tool)}” and waits for you.
            </p>
          </div>
        </div>
        <div className="mt-3 max-h-[min(20rem,40vh)] space-y-3 overflow-y-auto px-1 pb-1">
          <p dir="auto" className="text-body-sm wrap-anywhere whitespace-pre-line">
            {question.message}
          </p>
          {question.kind === "link" ? (
            <p className="rounded-xl bg-ink/[0.04] px-3 py-2 text-body-sm wrap-anywhere">
              <span className="block font-semibold">{new URL(question.url).host}</span>
              <span className="text-ink-secondary">{question.url}</span>
            </p>
          ) : null}
          {fields.map((field) => (
            <FieldInput
              key={field.name}
              field={field}
              value={values[field.name]}
              onChange={(value) => setValues((now) => ({ ...now, [field.name]: value }))}
            />
          ))}
        </div>
        <p className="mt-2 rounded-xl bg-ink/[0.04] px-3 py-2 text-body-sm text-ink-secondary">
          {question.kind === "link"
            ? `${service} wrote this. Open it only if you know the address.`
            : `Your answer goes to ${service}. Never write a password or a code here.`}
        </p>
        {answer.error ? (
          <p role="alert" className="mt-2 text-body-sm text-danger">
            {errorText(answer.error, "That did not work. Try again.")}
          </p>
        ) : null}
        <div className="mt-3 flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={answer.isPending}
            onClick={() => answer.mutate(null)}
          >
            Do not answer
          </Button>
          {question.kind === "link" ? (
            <Button
              type="button"
              disabled={answer.isPending}
              onClick={() => {
                window.open(question.url, "_blank", "noopener,noreferrer");
                answer.mutate({});
              }}
            >
              <ExternalLink aria-hidden="true" />
              Open page
            </Button>
          ) : (
            <Button type="submit" disabled={missing || answer.isPending}>
              Send answer
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}

function FieldInput({
  field: { label, hint, type, required, options = [] },
  value,
  onChange,
}: {
  field: Field;
  value: Values[string] | undefined;
  onChange: (value: Values[string]) => void;
}) {
  const id = useId();
  const about = hint ? { "aria-describedby": `${id}-hint` } : {};
  const note = hint ? (
    <p id={`${id}-hint`} className="text-label text-ink-tertiary">
      {hint}
    </p>
  ) : null;
  const name = required ? label : `${label} (optional)`;
  if (type === "yesno") {
    return (
      <div className="space-y-1">
        <Label className="flex items-center gap-2 font-normal">
          <Checkbox
            {...about}
            checked={value === true}
            onCheckedChange={(checked) => onChange(checked)}
          />
          {label}
        </Label>
        {note}
      </div>
    );
  }
  if (type === "choices") {
    const chosen = Array.isArray(value) ? value : [];
    return (
      <fieldset className="space-y-1.5" {...about}>
        <legend className="text-body-sm font-medium">{name}</legend>
        {note}
        {options.map((option) => (
          <Label key={option.value} className="flex items-center gap-2 font-normal">
            <Checkbox
              checked={chosen.includes(option.value)}
              onCheckedChange={(checked) =>
                onChange(
                  checked
                    ? [...chosen, option.value]
                    : chosen.filter((one) => one !== option.value),
                )
              }
            />
            {option.label}
          </Label>
        ))}
      </fieldset>
    );
  }
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{name}</Label>
      {type === "choice" ? (
        <OptionSelect
          id={id}
          aria-label={name}
          className="w-full"
          placeholder="Choose"
          value={typeof value === "string" ? value : ""}
          options={options}
          onValueChange={onChange}
        />
      ) : (
        <Input
          id={id}
          {...about}
          type={type === "number" ? "number" : "text"}
          step="any"
          autoComplete="off"
          maxLength={4000}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {note}
    </div>
  );
}
