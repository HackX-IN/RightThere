// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { ArrowLeft, ChevronRight, Plus, ScrollText, XIcon } from "lucide-react";
import { useId, useState } from "react";
import { api, errorText, type Skill, useSave, useSkills } from "../lib/api.ts";
import { ConfirmDialog } from "../shell/dialogs.tsx";
import { Button } from "../ui/button.tsx";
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
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = skills.data?.filter(({ name, description }) =>
    `${name} ${description}`.toLowerCase().includes(needle),
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(760px,calc(100%-2rem))] max-h-[calc(100%-2rem)] w-[min(760px,calc(100%-2rem))] flex-col gap-0 overflow-hidden bg-app p-0 sm:max-w-[760px]"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 px-6 pt-6 pb-4 sm:px-8">
          <div>
            <DialogTitle className="text-heading3 font-semibold">Skills</DialogTitle>
            <DialogDescription className="mt-1">
              Ways of working that you write once and give to any bot.
            </DialogDescription>
          </div>
          <div className="flex items-center gap-2">
            {editing ? null : (
              <Button variant="outline" size="sm" onClick={() => setEditing("new")}>
                <Plus />
                New skill
              </Button>
            )}
            <DialogClose aria-label="Close skills" render={<Button variant="round" size="icon" />}>
              <XIcon />
            </DialogClose>
          </div>
        </header>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-6 pt-1 pb-8 sm:px-8">
          {editing ? (
            <SkillForm skill={editing === "new" ? null : editing} onBack={() => setEditing(null)} />
          ) : (
            <>
              <Input
                size="lg"
                aria-label="Search skills"
                placeholder="Search skills"
                className="mb-5 rounded-full px-4"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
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
                    <span className="block truncate text-body font-normal" dir="auto">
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
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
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
        <Input
          id={ids.description}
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
      {deleting && skill ? (
        <ConfirmDialog
          title={`Delete ${skill.name}?`}
          description="Bots that use it lose it. It is deleted for good."
          confirmLabel="Delete skill"
          busy={remove.isPending}
          failed={remove.isError}
          onCancel={() => setDeleting(false)}
          onConfirm={() => remove.mutate(undefined)}
        />
      ) : null}
    </form>
  );
}
