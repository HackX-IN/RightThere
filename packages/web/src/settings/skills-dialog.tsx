// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { ArrowLeft, ChevronRight, Plus, ScrollText, Search, XIcon } from "lucide-react";
import { useId, useState } from "react";
import { Markdown } from "../chat/markdown.tsx";
import { api, errorText, type Skill, useSave, useSkills } from "../lib/api.ts";
import { READY_SKILLS, type ReadySkill } from "../skills/ready-skills.ts";
import { Button } from "../ui/button.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Field, FieldDescription, FieldLabel } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { SectionHeading } from "../ui/section-heading.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { IconTile } from "./rows.tsx";

export function SkillsDialog({ onClose }: { onClose: () => void }) {
  const skills = useSkills();
  const [editing, setEditing] = useState<Skill | "new" | null>(null);
  const [reading, setReading] = useState<ReadySkill | null>(null);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = skills.data?.filter(({ name, description }) =>
    `${name} ${description}`.toLowerCase().includes(needle),
  );
  const names = new Set(skills.data?.map(({ name }) => name.trim().toLowerCase()));
  const ready = skills.data
    ? READY_SKILLS.filter(
        ({ name, hint, description }) =>
          !names.has(name.toLowerCase()) &&
          `${name} ${hint} ${description}`.toLowerCase().includes(needle),
      )
    : [];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[min(760px,calc(100%-2rem))] min-h-[min(460px,calc(100%-2rem))] w-[min(760px,calc(100%-2rem))] flex-col gap-0 overflow-hidden bg-app p-0 sm:max-w-[760px]"
      >
        <header className="grid shrink-0 grid-cols-[1fr_auto] items-center gap-x-4 px-6 pt-5 pb-4 sm:px-8">
          <DialogTitle className="text-heading3 font-semibold">Skills</DialogTitle>
          <div className="flex items-center gap-2">
            {editing || reading ? null : (
              <Button variant="outline" size="sm" onClick={() => setEditing("new")}>
                <Plus />
                New skill
              </Button>
            )}
            <DialogClose aria-label="Close skills" render={<Button variant="round" size="icon" />}>
              <XIcon />
            </DialogClose>
          </div>
          <DialogDescription className="col-span-2 mt-1">
            Ways of working that you write once and give to any bot.
          </DialogDescription>
        </header>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-6 pt-1 pb-8 sm:px-8">
          {editing ? (
            <SkillForm skill={editing === "new" ? null : editing} onBack={() => setEditing(null)} />
          ) : reading ? (
            <ReadySkillPage skill={reading} onBack={() => setReading(null)} />
          ) : (
            <>
              <label className="mb-5 flex h-9 items-center gap-2 rounded-full bg-ink/[0.06] ps-3 pe-4 text-body-sm focus-within:outline-2 focus-within:outline-focus">
                <Search aria-hidden="true" className="size-4 shrink-0 text-ink-secondary" />
                <input
                  aria-label="Search skills"
                  placeholder="Search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-secondary"
                />
              </label>
              <SectionHeading variant="label" className="mb-2">
                Your skills
              </SectionHeading>
              {skills.isPending ? (
                <Spinner className="mx-auto my-10 size-5 text-ink-secondary" />
              ) : null}
              {shown?.map((skill) => (
                <Button
                  key={skill.id}
                  variant="ghost"
                  onClick={() => setEditing(skill)}
                  className="-mx-2.5 flex h-auto w-[calc(100%+1.25rem)] justify-start gap-3.5 rounded-xl px-2.5 py-2.5 text-start whitespace-normal"
                >
                  <IconTile>
                    <ScrollText />
                  </IconTile>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-normal text-ink" dir="auto">
                      {skill.name}
                    </span>
                    <span
                      className="mt-0.5 block truncate text-body-sm font-normal text-ink-secondary"
                      dir="auto"
                    >
                      {skill.description}
                    </span>
                  </span>
                  <ChevronRight className="text-ink-secondary" />
                </Button>
              ))}
              {shown?.length === 0 ? (
                <p role="status" className="text-body text-ink-secondary">
                  {needle
                    ? "No skills match your search."
                    : "None yet. For example, how you like reports written."}
                </p>
              ) : null}
              {skills.isError ? (
                <p role="alert" className="text-body text-ink-secondary">
                  Could not load your skills.
                </p>
              ) : null}
              {ready.length > 0 ? (
                <section className="mt-8">
                  <SectionHeading variant="label" className="mb-2">
                    Ready to add
                  </SectionHeading>
                  {ready.map((skill) => (
                    <ReadySkillRow
                      key={skill.name}
                      skill={skill}
                      onRead={() => setReading(skill)}
                    />
                  ))}
                </section>
              ) : null}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const add = ({ name, description, body }: ReadySkill) =>
  api.skills.save({ name, description, body });

function ReadySkillRow({ skill, onRead }: { skill: ReadySkill; onRead: () => void }) {
  const save = useSave(() => add(skill));
  return (
    <div className="-mx-2.5 rounded-xl pe-2.5 hover:bg-ink/[0.04]">
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          onClick={onRead}
          className="flex h-auto min-w-0 flex-1 justify-start gap-3.5 rounded-xl px-2.5 py-2.5 text-start whitespace-normal hover:bg-transparent"
        >
          <IconTile>
            <ScrollText />
          </IconTile>
          <span className="min-w-0 flex-1">
            <span className="block text-body font-normal text-ink">{skill.name}</span>
            <span className="mt-0.5 block text-body-sm font-normal text-ink-secondary">
              {skill.hint}
            </span>
          </span>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          aria-label={`Add ${skill.name}`}
          disabled={save.isPending}
          onClick={() => save.mutate(undefined)}
        >
          Add
        </Button>
      </div>
      {save.isError ? (
        <p role="alert" className="px-2.5 pb-2.5 text-body-sm text-danger">
          {errorText(save.error, "Could not add it.")}
        </p>
      ) : null}
    </div>
  );
}

function ReadySkillPage({ skill, onBack }: { skill: ReadySkill; onBack: () => void }) {
  const save = useSave(() => add(skill), onBack);
  return (
    <article className="space-y-6">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          className="-ms-2 text-ink-secondary"
          aria-label="Back"
          autoFocus
          onClick={onBack}
        >
          <ArrowLeft />
        </Button>
        <SectionHeading as="h2" variant="heading" className="min-w-0 flex-1">
          {skill.name}
        </SectionHeading>
        <Button size="sm" disabled={save.isPending} onClick={() => save.mutate(undefined)}>
          Add skill
        </Button>
      </div>
      {save.isError ? (
        <p role="alert" className="text-body-sm text-danger">
          {errorText(save.error, "Could not add it.")}
        </p>
      ) : null}
      <section>
        <SectionHeading variant="label" className="mb-1.5">
          When to use it
        </SectionHeading>
        <p className="text-body text-ink">{skill.description}</p>
      </section>
      <section>
        <SectionHeading variant="label" className="mb-1.5">
          Instructions
        </SectionHeading>
        <div className="text-body text-ink">
          <Markdown text={skill.body} />
        </div>
      </section>
      <p className="text-body-sm text-ink-secondary">
        You can change it after adding it. Turn it on for a bot in that bot's settings.
      </p>
    </article>
  );
}

function SkillForm({ skill, onBack }: { skill: Skill | null; onBack: () => void }) {
  const [name, setName] = useState(skill?.name ?? "");
  const [description, setDescription] = useState(skill?.description ?? "");
  const [body, setBody] = useState(skill?.body ?? "");
  const [deleting, setDeleting] = useState(false);
  const ids = { name: useId(), description: useId(), body: useId() };
  const save = useSave(
    () => api.skills.save({ ...(skill && { id: skill.id }), name, description, body }),
    onBack,
  );
  const remove = useSave(async () => {
    if (skill) await api.skills.delete({ id: skill.id });
  }, onBack);
  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(undefined);
      }}
    >
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          className="-ms-2 text-ink-secondary"
          aria-label="Back"
          onClick={onBack}
        >
          <ArrowLeft />
        </Button>
        <SectionHeading as="h2" variant="heading">
          {skill ? skill.name : "New skill"}
        </SectionHeading>
      </div>
      <Field>
        <FieldLabel htmlFor={ids.name}>Name</FieldLabel>
        <Input
          id={ids.name}
          maxLength={40}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={ids.description}>When to use it</FieldLabel>
        <Textarea
          id={ids.description}
          className="field-sizing-content min-h-0 resize-none"
          rows={1}
          maxLength={300}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={ids.body}>Instructions</FieldLabel>
        <Textarea
          id={ids.body}
          className="field-sizing-content min-h-40 resize-none"
          maxLength={8000}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
        <FieldDescription>Turn it on for a bot in that bot's settings.</FieldDescription>
      </Field>
      {save.isError ? (
        <p role="alert" className="text-body-sm text-danger">
          {errorText(save.error, "Could not save. Names use letters, numbers and spaces.")}
        </p>
      ) : null}
      <ConfirmInline
        asking={deleting}
        question={`Delete ${skill?.name}?`}
        description="Bots that use it lose it. It is deleted for good."
        confirmLabel="Delete skill"
        busy={remove.isPending}
        failed={remove.isError}
        onCancel={() => setDeleting(false)}
        onConfirm={() => remove.mutate(undefined)}
      >
        <div className="flex justify-between">
          <Button
            type="submit"
            disabled={!name.trim() || !description.trim() || !body.trim() || save.isPending}
          >
            Save
          </Button>
          {skill ? (
            <Button variant="destructive-secondary" onClick={() => setDeleting(true)}>
              Delete skill
            </Button>
          ) : null}
        </div>
      </ConfirmInline>
    </form>
  );
}
