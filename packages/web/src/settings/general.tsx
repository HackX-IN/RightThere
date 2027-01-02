import { useQuery } from "@tanstack/react-query";
import {
  AlarmClock,
  AppWindow,
  BellRing,
  CalendarClock,
  CornerDownLeft,
  EyeOff,
  MessageCircle,
  Power,
  ShieldCheck,
  Smile,
  Speech,
  SunMoon,
  TriangleAlert,
  UsersRound,
  Video,
  Volume2,
  Wind,
  ZoomIn,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { api, errorText, useSave } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";
import { mac } from "../lib/keys.ts";
import { chime } from "../lib/notices.ts";
import { setPreference, usePreference } from "../lib/preferences.ts";
import { bell } from "../lib/sound.ts";
import { Form, FormField, FormPart } from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { MacAccessGroup } from "./mac-access.tsx";
import { SettingsGroup, SettingsRow, SettingsSwitchRow } from "./rows.tsx";
import { ServerRow } from "./server-row.tsx";
import { useChoices } from "./use-choices.ts";

const THEMES = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;
const AVATARS = [
  { value: "characters", label: "Characters" },
  { value: "plain", label: "Plain" },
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
    label: mac ? "⌘ Enter" : "Ctrl + Enter",
  },
] as const;

export function General() {
  const ids = { theme: useId(), size: useId(), send: useId(), avatars: useId() };
  const theme = usePreference("theme");
  const motion = usePreference("motion");
  const send = usePreference("send");
  const suggestions = usePreference("suggestions");
  const avatars = usePreference("avatars");
  const { own, choose } = useChoices();
  return (
    <>
      <Profile />
      <MacAccessGroup />
      <SettingsGroup title="Look">
        <SettingsRow
          icon={<SunMoon />}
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
            icon={<ZoomIn />}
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
        <SettingsRow
          icon={<Smile />}
          label="Bot pictures"
          description="Plain shows the first letter of each name."
          labelFor={ids.avatars}
          control={
            <OptionSelect
              id={ids.avatars}
              className="w-40"
              value={avatars}
              options={AVATARS}
              onValueChange={(next) => setPreference("avatars", next)}
            />
          }
        />
        <SettingsSwitchRow
          icon={<Wind />}
          label="Reduce motion"
          description="Your bots sit still, and pages change without moving."
          checked={motion === "off"}
          onCheckedChange={(on) => setPreference("motion", on ? "off" : "system")}
        />
      </SettingsGroup>
      <Notifications />
      <SettingsGroup title="Chats">
        <SettingsRow
          icon={<CornerDownLeft />}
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
          icon={<UsersRound />}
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
              icon={<AppWindow />}
              label="Keep running when the window is closed"
              description="Schedules, Telegram and meetings go on. Quit from the icon next to the clock."
              checked={own.background}
              disabled={choose.isPending}
              onCheckedChange={(background) => choose.mutate({ background })}
            />
            <SettingsSwitchRow
              icon={<Power />}
              label="Start with the computer"
              description={
                own.store
                  ? "Turn it on in Windows Settings, under Apps, then Startup."
                  : own.canLogin
                    ? "Opens when you sign in."
                    : "Works once RightThere is installed."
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
    <Form
      title="About you"
      start={false}
      save={save}
      submit="Save"
      saved="Saved"
      idle={!changed}
      problem={save.isError && errorText(save.error, "Could not save it.")}
      onSubmit={() => save.mutate(undefined)}
      onCancel={() => {
        setName(saved?.name ?? "");
        setAbout(saved?.about ?? "");
        save.reset();
      }}
    >
      <FormPart>
        <FormField label="What your bots call you">
          {(control) => (
            <Input
              {...control}
              autoComplete="off"
              maxLength={60}
              placeholder="Your name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </FormField>
        <FormField label="What they should know" help="Every bot reads this before it answers.">
          {(control) => (
            <Textarea
              {...control}
              className="max-h-48 min-h-20 resize-none"
              maxLength={2000}
              placeholder="e.g. I run a small bakery in Leeds. Keep answers short, and use pounds."
              value={about}
              onChange={(event) => setAbout(event.target.value)}
            />
          )}
        </FormField>
      </FormPart>
    </Form>
  );
}

const TELL = [
  {
    name: "tell-approval",
    icon: <ShieldCheck />,
    label: "Needs your OK",
    text: "Before a bot sends, changes or buys.",
  },
  {
    name: "tell-reply",
    icon: <MessageCircle />,
    label: "Replies",
    text: "While you work in another app. In here the chat list shows them.",
  },
  {
    name: "tell-task",
    icon: <CalendarClock />,
    label: "Scheduled tasks",
    text: "When one is done or did not work.",
  },
  {
    name: "tell-meeting",
    icon: <Video />,
    label: "Meetings",
    text: "Waiting to be let in, trouble, and notes.",
  },
  {
    name: "tell-problem",
    icon: <TriangleAlert />,
    label: "Problems",
    text: "A bot could not reply or lost its sign-in.",
  },
] as const;

function Notifications() {
  const notify = usePreference("notify");
  const discreet = usePreference("discreet");
  const sound = usePreference("sound");
  const bellOn = usePreference("reminder-sound");
  const spoken = usePreference("reminder-voice");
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
          icon={<BellRing />}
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
            icon={<EyeOff />}
            label="Hide what they say"
            description="Shows who needs you, but no content. Good for a shared or locked screen."
            checked={discreet === "on"}
            onCheckedChange={(on) => setPreference("discreet", on ? "on" : "off")}
          />
        ) : null}
        <SettingsSwitchRow
          icon={<Volume2 />}
          label="Play a sound"
          checked={sound === "on"}
          onCheckedChange={(on) => {
            setPreference("sound", on ? "on" : "off");
            if (on) chime();
          }}
        />
        <SettingsSwitchRow
          icon={<AlarmClock />}
          label="Ring for reminders"
          description="A bell when a schedule has written something."
          checked={bellOn === "on"}
          onCheckedChange={(on) => {
            setPreference("reminder-sound", on ? "on" : "off");
            if (on) void bell();
          }}
        />
        <SettingsSwitchRow
          icon={<Speech />}
          label="Say reminders aloud"
          description="The bot reads the start of it in its own voice."
          checked={spoken === "on"}
          onCheckedChange={(on) => setPreference("reminder-voice", on ? "on" : "off")}
        />
      </SettingsGroup>
    </>
  );
}

function TellRow({ name, label, text, icon }: (typeof TELL)[number]) {
  const value = usePreference(name);
  return (
    <SettingsSwitchRow
      icon={icon}
      label={label}
      description={text}
      checked={value === "on"}
      onCheckedChange={(on) => setPreference(name, on ? "on" : "off")}
    />
  );
}
