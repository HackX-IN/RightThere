import { useQuery } from "@tanstack/react-query";
import { FolderGit2, Plus } from "lucide-react";
import { useState } from "react";
import { api, errorText, useBots, useSave } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";
import { separatorTime } from "../lib/time.ts";
import { Button } from "../ui/button.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import { FormField } from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { IconTile, SettingsCard, SettingsGroup, SettingsListRow } from "./rows.tsx";
import { Subpage } from "./subpage.tsx";

type Project = Awaited<ReturnType<typeof api.projects.list>>[number];

export function ProjectSettings() {
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api.projects.list() });
  const bots = useBots();
  const [editing, setEditing] = useState<Project | "new" | null>(null);
  const add = (
    <Button
      variant="secondary"
      size="sm"
      disabled={!bots.data?.length}
      onClick={() => setEditing("new")}
    >
      <Plus aria-hidden="true" /> Add project
    </Button>
  );
  return (
    <>
      {projects.data?.length === 0 || projects.isError ? (
        <SettingsCard>
          <EmptyState
            look={{ kind: "bear", color: "#3d8bff" }}
            icon={FolderGit2}
            title={projects.isError ? "Could not load your projects" : "No projects yet"}
            action={add}
          >
            Choose a folder you work in. Your bots learn its parts and what changed lately.
          </EmptyState>
        </SettingsCard>
      ) : (
        <SettingsGroup title="Projects" action={add}>
          {(projects.data ?? []).map((project) => (
            <SettingsListRow
              key={project.id}
              leading={
                <IconTile>
                  <FolderGit2 />
                </IconTile>
              }
              label={
                <>
                  <span className="block truncate">{project.name}</span>
                  <span
                    className={`block truncate text-body-sm ${project.problem ? "text-danger" : "text-ink-secondary"}`}
                  >
                    {project.problem || project.path}
                  </span>
                </>
              }
              onClick={() => setEditing(project)}
            />
          ))}
        </SettingsGroup>
      )}
      {editing ? (
        <ProjectPage
          project={
            editing === "new"
              ? null
              : (projects.data?.find(({ id }) => id === editing.id) ?? editing)
          }
          onBack={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}

function ProjectPage({ project, onBack }: { project: Project | null; onBack: () => void }) {
  const bots = useBots();
  const [name, setName] = useState(project?.name ?? "");
  const [path, setPath] = useState(project?.path ?? "");
  const [chosen, setChosen] = useState<string[] | null>(project?.botIds ?? null);
  const [tried, setTried] = useState(false);
  const [removing, setRemoving] = useState(false);
  // A new project is for every bot until the owner says otherwise.
  const botIds = chosen ?? (bots.data ?? []).map(({ id }) => id);

  const save = useSave(async () => {
    const fields = { name: name.trim(), path: path.trim(), botIds };
    if (project) await api.projects.update({ id: project.id, ...fields });
    else await api.projects.add(fields);
  }, onBack);
  const refresh = useSave(() => api.projects.refresh({ id: project?.id ?? "" }));
  const remove = useSave(() => api.projects.remove({ id: project?.id ?? "" }), onBack);

  const choose = async () => {
    const folder = await desktop?.chooseFolder?.();
    if (!folder) return;
    setPath(folder);
    if (!name.trim()) setName(folder.split(/[\\/]/).filter(Boolean).at(-1) ?? "");
  };

  return (
    <Subpage
      title={project ? project.name : "Add project"}
      description="Your bots get a short map of the folder and its git history, not the files."
      busy={save.isPending || remove.isPending}
      onBack={onBack}
    >
      <form
        noValidate
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (name.trim() && path.trim() && botIds.length > 0 && !save.isPending) {
            save.mutate(undefined);
          }
        }}
      >
        <FormField label="Folder" failed={tried && !path.trim() ? "Choose a folder." : null}>
          {(control) => (
            <div className="flex gap-2">
              <Input
                {...control}
                autoComplete="off"
                spellCheck={false}
                placeholder="The whole path of the folder"
                value={path}
                onChange={(event) => setPath(event.target.value)}
              />
              {desktop?.chooseFolder ? (
                <Button type="button" variant="secondary" size="lg" onClick={() => void choose()}>
                  Choose
                </Button>
              ) : null}
            </div>
          )}
        </FormField>
        <FormField label="Name" failed={tried && !name.trim() ? "Give it a name." : null}>
          {(control) => (
            <Input
              {...control}
              autoComplete="off"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Bots that know it" failed={tried && !botIds.length && "Choose a bot."}>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {(bots.data ?? []).map((bot) => (
              <label key={bot.id} htmlFor={`project-${bot.id}`} className="flex gap-2 text-body">
                <Checkbox
                  id={`project-${bot.id}`}
                  checked={botIds.includes(bot.id)}
                  onCheckedChange={(on) =>
                    setChosen(
                      on === true ? [...botIds, bot.id] : botIds.filter((id) => id !== bot.id),
                    )
                  }
                />
                {bot.name}
              </label>
            ))}
          </div>
        </FormField>
        {save.error || refresh.error ? (
          <p role="alert" className="text-body-sm text-danger">
            {errorText(save.error ?? refresh.error, "Could not save it.")}
          </p>
        ) : null}
        <ConfirmInline
          asking={removing}
          question={`Remove ${project?.name}?`}
          description="Your bots forget the map. The folder is not touched."
          confirmLabel="Remove"
          busy={remove.isPending}
          failed={remove.isError}
          onCancel={() => setRemoving(false)}
          onConfirm={() => remove.mutate(undefined)}
        >
          <div className="flex flex-wrap items-center gap-2">
            {project ? (
              <Button
                type="button"
                variant="destructive-ghost"
                size="lg"
                className="-ms-3"
                onClick={() => setRemoving(true)}
              >
                Remove
              </Button>
            ) : null}
            <span className="me-auto" />
            <Button type="button" variant="ghost" size="lg" onClick={onBack}>
              Cancel
            </Button>
            <Button type="submit" size="lg" disabled={save.isPending}>
              {save.isPending ? "Reading the folder" : "Save"}
            </Button>
          </div>
        </ConfirmInline>
      </form>
      {project?.map ? (
        <SettingsGroup title="What your bots see">
          <div className="flex items-center gap-3 px-4 py-2">
            <span className="me-auto text-body-sm text-ink-secondary">
              Made {separatorTime(project.builtAt)}. It updates itself after a new commit.
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={refresh.isPending}
              onClick={() => refresh.mutate(undefined)}
            >
              Read again
            </Button>
          </div>
          <pre className="max-h-80 overflow-auto px-4 py-3 font-mono text-label whitespace-pre-wrap text-ink-secondary select-text wrap-anywhere">
            {project.map}
          </pre>
        </SettingsGroup>
      ) : null}
    </Subpage>
  );
}
