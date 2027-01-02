// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { ChevronRight, Plus, ScrollText, Search, Sparkles, XIcon } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Markdown } from "../chat/markdown.tsx";
import {
  api,
  errorText,
  type Skill,
  type SkillDraft,
  useSave,
  useSkillDrafts,
  useSkills,
} from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";
import { NAME } from "../lib/names.ts";
import { READY_SKILLS, type ReadySkill } from "../skills/ready-skills.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Form, FormField, FormPart } from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { Loader } from "../ui/loader.tsx";
import { SectionHeading } from "../ui/section-heading.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { IconTile } from "./rows.tsx";
import { Subpage, SubpageHost } from "./subpage.tsx";

export function SkillsDialog({
  draftId,
  onClose,
}: {
  /** A suggestion to open at once. */
  draftId?: string | undefined;
  onClose: () => void;
}) {
  const skills = useSkills();
  const drafts = useSkillDrafts();
  const [editing, setEditing] = useState<Skill | "new" | null>(null);
  const [reviewing, setReviewing] = useState(draftId ?? null);
  const draft = drafts.data?.find(({ id }) => id === reviewing);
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
  // A skill has a page of its own here, in the place of the list. See `Subpage`.
  const [host, setHost] = useState<HTMLElement | null>(null);
  const back = useRef<(() => void) | null>(null);
  const subpages = useMemo(() => ({ host, back }), [host]);
  const paged = editing !== null || reading !== null || draft !== undefined;
  return (
    <Dialog
      open
      onOpenChange={(open, { reason }) => {
        if (open) return;
        if (reason === "escape-key" && back.current) back.current();
        else onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        // Stays below the Mac's own window buttons.
        data-mac={desktop?.platform === "darwin" || undefined}
        className="data-mac:max-h-[min(760px,calc(100%-5.5rem))] flex max-h-[min(760px,calc(100%-2rem))] min-h-[min(460px,calc(100%-5.5rem))] w-[min(760px,calc(100%-2rem))] flex-col gap-0 overflow-hidden bg-app p-0 sm:max-w-[760px]"
      >
        <header
          className={
            paged
              ? "sr-only"
              : "flex shrink-0 items-start justify-between gap-4 px-6 pt-5 pb-4 sm:px-8"
          }
        >
          <div className="min-w-0">
            <DialogTitle className="text-heading3 font-semibold">Skills</DialogTitle>
            <DialogDescription className="mt-1">
              Ways of working that you write once and give to any bot.
            </DialogDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            className={`me-10 mt-0.5 ${paged ? "hidden" : ""}`}
            onClick={() => setEditing("new")}
          >
            <Plus />
            New skill
          </Button>
        </header>
        <DialogClose
          aria-label="Close skills"
          render={
            <Button
              variant="round"
              size="icon"
              className="absolute end-4 top-4 z-10 sm:end-6 sm:top-5"
            />
          }
        >
          <XIcon />
        </DialogClose>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div ref={setHost} className={paged ? "px-4 pt-5 pb-6 sm:px-6" : ""} />
          <SubpageHost value={subpages}>
            {editing ? (
              <SkillPage
                skill={editing === "new" ? null : editing}
                others={skills.data ?? []}
                onBack={() => setEditing(null)}
              />
            ) : null}
            {draft ? (
              <SkillPage
                key={draft.id}
                skill={null}
                draft={draft}
                others={skills.data ?? []}
                onBack={() => setReviewing(null)}
              />
            ) : null}
            {reading ? <ReadySkillPage skill={reading} onBack={() => setReading(null)} /> : null}
          </SubpageHost>
          <div className={paged ? "hidden" : "px-6 pt-1 pb-8 sm:px-8"}>
            <label className="mb-5 flex h-9 items-center gap-2 rounded-full bg-ink/[0.06] ps-3 pe-4 text-body-sm focus-within:outline-2 focus-within:outline-focus">
              <Search aria-hidden="true" className="size-4 shrink-0 text-ink-secondary" />
              <input
                aria-label="Search skills"
                placeholder="Search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-placeholder"
              />
            </label>
            {drafts.data?.length ? (
              <section className="mb-7">
                <SectionHeading variant="label" className="mb-2">
                  Suggested by your bots
                </SectionHeading>
                {drafts.data.map((one) => (
                  <Button
                    key={one.id}
                    variant="ghost"
                    onClick={() => setReviewing(one.id)}
                    className="-mx-2.5 flex h-auto w-[calc(100%+1.25rem)] justify-start gap-3.5 rounded-xl px-2.5 py-2.5 text-start whitespace-normal"
                  >
                    <IconTile>
                      <Sparkles />
                    </IconTile>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-normal text-ink" dir="auto">
                        {one.name}
                      </span>
                      <span className="mt-0.5 block text-body-sm font-normal text-ink-secondary">
                        {one.skillId ? "A change to your skill" : "A new skill"}. Not in use until
                        you save it.
                      </span>
                    </span>
                    <ChevronRight className="text-ink-secondary" />
                  </Button>
                ))}
              </section>
            ) : null}
            <SectionHeading variant="label" className="mb-2">
              Your skills
            </SectionHeading>
            {skills.isPending ? <Loader className="my-10" /> : null}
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
                    className="mt-0.5 line-clamp-2 text-pretty text-body-sm font-normal text-ink-secondary"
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
                  <ReadySkillRow key={skill.name} skill={skill} onRead={() => setReading(skill)} />
                ))}
              </section>
            ) : null}
          </div>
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
    <Subpage
      title={skill.name}
      description={skill.hint}
      leading={<AppLogo fallback={ScrollText} />}
      busy={save.isPending}
      onBack={onBack}
    >
      <Form
        save={save}
        submit="Add skill"
        problem={save.isError && errorText(save.error, "Could not add it.")}
        onSubmit={() => save.mutate(undefined)}
        onCancel={onBack}
      >
        <FormPart>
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
        </FormPart>
      </Form>
    </Subpage>
  );
}

function SkillPage({
  skill,
  draft,
  others,
  onBack,
}: {
  skill: Skill | null;
  /** What a bot suggests. Saving it settles the suggestion. */
  draft?: SkillDraft;
  others: Skill[];
  onBack: () => void;
}) {
  const [name, setName] = useState((draft ?? skill)?.name ?? "");
  const [description, setDescription] = useState((draft ?? skill)?.description ?? "");
  const [body, setBody] = useState((draft ?? skill)?.body ?? "");
  const [deleting, setDeleting] = useState(false);
  const save = useSave(async () => {
    const fields = { name, description, body };
    if (draft) await api.skills.settle({ id: draft.id, fields });
    else await api.skills.save({ ...(skill && { id: skill.id }), ...fields });
  }, onBack);
  const remove = useSave(async () => {
    if (draft) await api.skills.settle({ id: draft.id, fields: null });
    else if (skill) await api.skills.delete({ id: skill.id });
  }, onBack);
  const typed = name.trim();
  const twin = others.some(
    (one) =>
      one.id !== (draft?.skillId ?? skill?.id) &&
      one.name.trim().toLowerCase() === typed.toLowerCase(),
  );
  return (
    <Subpage
      title={
        draft?.skillId
          ? `Change ${draft.name}?`
          : draft
            ? "Save this skill?"
            : (skill?.name ?? "New skill")
      }
      description={
        draft?.skillId
          ? "The bot suggests the last line. Change what you like. Nothing changes until you save."
          : draft
            ? "The bot wrote this down from its last task. Read it and take out what is private. Nothing uses it until you save."
            : "Explain a job once, the way you would to a new colleague."
      }
      leading={<AppLogo fallback={ScrollText} />}
      busy={save.isPending || remove.isPending}
      onBack={onBack}
    >
      <Form
        save={save}
        submit="Save"
        problem={save.isError && errorText(save.error, "Could not save. Your text is still here.")}
        onSubmit={() => save.mutate(undefined)}
        onCancel={onBack}
        extra={
          draft ? (
            <Button
              type="button"
              variant="destructive-ghost"
              size="lg"
              className="-ms-3"
              disabled={remove.isPending}
              onClick={() => remove.mutate(undefined)}
            >
              Throw away
            </Button>
          ) : skill ? (
            <Button
              type="button"
              variant="destructive-ghost"
              size="lg"
              className="-ms-3"
              onClick={() => setDeleting(true)}
            >
              Delete skill
            </Button>
          ) : null
        }
        confirm={{
          asking: deleting,
          question: `Delete ${skill?.name}?`,
          description: "Bots that use it lose it. It is deleted for good.",
          confirmLabel: "Delete skill",
          busy: remove.isPending,
          failed: remove.isError,
          onCancel: () => setDeleting(false),
          onConfirm: () => remove.mutate(undefined),
        }}
      >
        <FormPart>
          <FormField
            label="Name"
            help={twin ? "You already have a skill with this name." : undefined}
            missing={!typed && "Give it a name, so that you find it again."}
            problem={!NAME.test(typed) && "Use letters, numbers, spaces and . _ ' - only."}
          >
            {(control) => (
              <Input
                {...control}
                maxLength={40}
                autoComplete="off"
                placeholder="Weekly report"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </FormField>
          <FormField
            label="When to use it"
            help="The bot reads this line to decide whether the skill fits."
            missing={!description.trim() && "Say when a bot should use it."}
          >
            {(control) => (
              <Textarea
                {...control}
                className="min-h-9 resize-none py-[5px] md:py-[7px]"
                rows={1}
                maxLength={300}
                placeholder="When I ask for a summary of the week"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            )}
          </FormField>
          <FormField
            label="Instructions"
            help={
              draft
                ? draft.skillId
                  ? "Every bot with this skill follows it."
                  : "The bot that wrote it gets it when you save."
                : "Turn it on for a bot in that bot's settings."
            }
            missing={!body.trim() && "Write what the bot should do."}
          >
            {(control) => (
              <Textarea
                {...control}
                className="min-h-40 resize-none"
                maxLength={8000}
                placeholder={
                  "Three points, the most important first.\nThen one line about what comes next."
                }
                value={body}
                onChange={(event) => setBody(event.target.value)}
              />
            )}
          </FormField>
        </FormPart>
      </Form>
    </Subpage>
  );
}
