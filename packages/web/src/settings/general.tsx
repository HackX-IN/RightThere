import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { api, errorText, queryClient, useSave } from "../lib/api.ts";
import { type Choices, desktop } from "../lib/desktop.ts";
import { chime } from "../lib/notices.ts";
import { setPreference, usePreference } from "../lib/preferences.ts";
import { Button } from "../ui/button.tsx";
import { Field, FieldDescription, FieldLabel } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { SettingsGroup, SettingsRow, SettingsSwitchRow } from "./rows.tsx";
import { ServerRow } from "./server-row.tsx";
import { FormActions, FormCard } from "./subpage.tsx";

const THEMES = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;
const SIZES = [
  { value: "0.9", label: "Small" },
  { value: "1", label: "Normal" },
  { value: "1.1", label: "Large" },
  { value: "1.25", label: "Very large" },
] as const;
const SEND = [
  { value: "enter", label: "Enter" },
  {
    value: "ctrl-enter",
    label: navigator.platform.startsWith("Mac") ? "⌘ Enter" : "Ctrl + Enter",
  },
] as const;

export function General() {
  const ids = { theme: useId(), size: useId(), send: useId() };
  const theme = usePreference("theme");
  const motion = usePreference("motion");
  const send = usePreference("send");
  const suggestions = usePreference("suggestions");
  const choices = useQuery({
    queryKey: ["choices"],
    queryFn: async () => (await desktop?.choices()) ?? null,
    enabled: desktop !== undefined,
  });
  const choose = useSave(async (change: Partial<Choices>) => {
    queryClient.setQueryData(["choices"], await desktop?.choices(change));
  });
  const own = choices.data;
  return (
    <>
      <Profile />
      <SettingsGroup title="Look">
        <SettingsRow
          label="Appearance"
          labelFor={ids.theme}
          control={
            <OptionSelect
              id={ids.theme}
              className="w-40"
              value={theme}
              options={THEMES}
              onValueChange={(next) => setPreference("theme", next)}
            />
          }
        />
        {own ? (
          <SettingsRow
            label="Size of everything"
            labelFor={ids.size}
            control={
              <OptionSelect
                id={ids.size}
                className="w-40"
                value={String(own.zoom) as (typeof SIZES)[number]["value"]}
                options={SIZES}
                onValueChange={(next) => choose.mutate({ zoom: Number(next) })}
              />
            }
          />
        ) : null}
        <SettingsSwitchRow
          label="Reduce motion"
          description="Your bots sit still, and pages change without moving."
          checked={motion === "off"}
          onCheckedChange={(on) => setPreference("motion", on ? "off" : "system")}
        />
      </SettingsGroup>
      <Notifications />
      <SettingsGroup title="Chats">
        <SettingsRow
          label="Send a message with"
          labelFor={ids.send}
          control={
            <OptionSelect
              id={ids.send}
              className="w-40"
              value={send}
              options={SEND}
              onValueChange={(next) => setPreference("send", next)}
            />
          }
        />
        <SettingsSwitchRow
          label="Suggest teammates"
          description="Ready-made bots below your chats while you have only a few."
          checked={suggestions === "on"}
          onCheckedChange={(on) => setPreference("suggestions", on ? "on" : "off")}
        />
      </SettingsGroup>
      <SettingsGroup title={desktop ? "This computer" : "Your bots"}>
        <ServerRow />
        {own ? (
          <>
            <SettingsSwitchRow
              label="Keep running when the window is closed"
              description="Schedules, Telegram and meetings go on. Quit from the icon next to the clock."
              checked={own.background}
              disabled={choose.isPending}
              onCheckedChange={(background) => choose.mutate({ background })}
            />
            <SettingsSwitchRow
              label="Start with the computer"
              description={
                own.canLogin ? "Opens when you sign in." : "Works once RightThere is installed."
              }
              checked={own.login}
              disabled={choose.isPending || !own.canLogin}
              onCheckedChange={(login) => choose.mutate({ login })}
            />
          </>
        ) : null}
      </SettingsGroup>
    </>
  );
}

function Profile() {
  const ids = { name: useId(), about: useId() };
  const owner = useQuery({ queryKey: ["owner"], queryFn: () => api.owner.get() });
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const saved = owner.data;
  useEffect(() => {
    if (!saved) return;
    setName(saved.name);
    setAbout(saved.about);
  }, [saved]);
  const save = useSave(() => api.owner.save({ name, about }));
  const changed =
    saved !== undefined && (name.trim() !== saved.name || about.trim() !== saved.about);
  return (
    <section>
      <h3 className="mb-2.5 px-4 text-body-sm font-medium">About you</h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(undefined);
        }}
      >
        <FormCard>
          <Field>
            <FieldLabel htmlFor={ids.name}>What your bots call you</FieldLabel>
            <Input
              id={ids.name}
              autoComplete="off"
              maxLength={60}
              placeholder="Your name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={ids.about}>What they should know</FieldLabel>
            <Textarea
              id={ids.about}
              className="max-h-48 min-h-20 resize-none"
              maxLength={2000}
              placeholder="I run a small bakery in Leeds. Keep answers short, and use pounds."
              value={about}
              onChange={(event) => setAbout(event.target.value)}
            />
            <FieldDescription>Every bot reads this before it answers.</FieldDescription>
          </Field>
          {save.isError ? (
            <p role="alert" className="text-body-sm text-danger">
              {errorText(save.error, "Could not save it.")}
            </p>
          ) : null}
          {changed ? (
            <FormActions>
              <Button type="submit" disabled={save.isPending}>
                Save
              </Button>
            </FormActions>
          ) : null}
        </FormCard>
      </form>
    </section>
  );
}

const TELL = [
  { name: "tell-approval", label: "Needs your OK", text: "Before a bot sends, changes or buys." },
  { name: "tell-reply", label: "Replies", text: "From chats you are not looking at." },
  { name: "tell-task", label: "Scheduled tasks", text: "When one is done or did not work." },
  { name: "tell-meeting", label: "Meetings", text: "Waiting to be let in, trouble, and notes." },
  { name: "tell-problem", label: "Problems", text: "A bot could not reply or lost its sign-in." },
] as const;

function Notifications() {
  const notify = usePreference("notify");
  const discreet = usePreference("discreet");
  const sound = usePreference("sound");
  const [refused, setRefused] = useState(false);
  const turn = async (on: boolean) => {
    if (on && !desktop && (await Notification.requestPermission()) !== "granted") {
      return setRefused(true);
    }
    setRefused(false);
    setPreference("notify", on ? "on" : "off");
  };
  return (
    <>
      <SettingsGroup title="Notifications">
        {TELL.map((kind) => (
          <TellRow key={kind.name} {...kind} />
        ))}
      </SettingsGroup>
      <SettingsGroup title="How you are told">
        <SettingsSwitchRow
          label="Also outside the window"
          description={
            refused
              ? "Your browser does not allow it. Change that in the settings of this page."
              : "Uses the notifications of your computer while you work in another app."
          }
          checked={notify === "on"}
          onCheckedChange={(on) => void turn(on)}
        />
        {notify === "on" ? (
          <SettingsSwitchRow
            label="Hide what they say"
            description="Shows who needs you, but no content. Good for a shared or locked screen."
            checked={discreet === "on"}
            onCheckedChange={(on) => setPreference("discreet", on ? "on" : "off")}
          />
        ) : null}
        <SettingsSwitchRow
          label="Play a sound"
          checked={sound === "on"}
          onCheckedChange={(on) => {
            setPreference("sound", on ? "on" : "off");
            if (on) chime();
          }}
        />
      </SettingsGroup>
    </>
  );
}

function TellRow({ name, label, text }: (typeof TELL)[number]) {
  const value = usePreference(name);
  return (
    <SettingsSwitchRow
      label={label}
      description={text}
      checked={value === "on"}
      onCheckedChange={(on) => setPreference(name, on ? "on" : "off")}
    />
  );
}
