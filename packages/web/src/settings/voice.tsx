import { useQuery } from "@tanstack/react-query";
import { Check, Ear, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, type Bot, errorText, useBots, useSave, useVoice } from "../lib/api.ts";
import { setPreference, usePreference } from "../lib/preferences.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { Form, FormField, FormLink, FormPart, SECRET_NOTE, SecretInput } from "../ui/form.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { SettingsGroup, SettingsListRow, SettingsRow, SettingsSwitchRow } from "./rows.tsx";
import { Subpage } from "./subpage.tsx";

type Kind = Bot["voice"]["kind"];
const KIND_NAME: Record<Kind, string> = {
  system: "Your computer's voice",
  elevenlabs: "ElevenLabs",
  gemini: "Gemini",
};
const megabytes = (bytes: number) => Math.round(bytes / 1_000_000);

export function VoiceSettings({ onModels }: { onModels: () => void }) {
  const state = useVoice();
  const calls = usePreference("calls");
  const bots = useBots();
  const [choosing, setChoosing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const removeKey = useSave(() => api.voice.setKey({ key: "" }));
  const bot = bots.data?.find(({ id }) => id === choosing);
  return (
    <>
      <Hearing />
      <SettingsGroup>
        <SettingsSwitchRow
          label="Voice calls"
          description="An early version. It adds a call button to the top of each chat."
          checked={calls === "on"}
          onCheckedChange={(on) => setPreference("calls", on ? "on" : "off")}
        />
      </SettingsGroup>
      <SettingsGroup title="How your bots sound">
        {bots.data?.map((one) => (
          <SettingsListRow
            key={one.id}
            leading={<BotAvatar look={readLook(one.avatar, one.id)} size={32} />}
            label={one.name}
            onClick={() => setChoosing(one.id)}
          >
            <span className="min-w-20 shrink-[3] truncate text-end text-body-sm text-ink-secondary">
              {KIND_NAME[one.voice.kind]}
            </span>
          </SettingsListRow>
        ))}
        {bots.data?.length ? null : (
          <SettingsRow label={<span className="text-ink-secondary">No bots yet</span>} />
        )}
      </SettingsGroup>
      <SettingsGroup title="More natural voices">
        <SettingsRow
          leading={<AppLogo id="elevenlabs" />}
          label="ElevenLabs"
          description={
            state.data?.elevenlabs
              ? "Key saved, encrypted"
              : "Your own key. They bill what your bots say."
          }
          control={
            state.data?.elevenlabs ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={removeKey.isPending}
                onClick={() => removeKey.mutate(undefined)}
              >
                Remove
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
                Connect
              </Button>
            )
          }
        />
        <SettingsRow
          leading={<AppLogo id="gemini" />}
          label="Gemini"
          description={
            state.data?.gemini
              ? "Uses the Gemini key from Models"
              : "Works with a Gemini key. With a free key, Google may use what is said."
          }
          control={
            state.data?.gemini ? (
              <Check aria-label="Connected" className="size-4 text-success" />
            ) : (
              <Button variant="secondary" size="sm" onClick={onModels}>
                Connect
              </Button>
            )
          }
        />
      </SettingsGroup>
      <p className="px-4 text-body-sm text-ink-secondary">
        Your own voice stays on this computer. Only the bot's words go to ElevenLabs or Google, and
        only when you choose one of their voices.
      </p>
      {adding ? <KeyPage onBack={() => setAdding(false)} /> : null}
      {bot ? <VoicePage bot={bot} onBack={() => setChoosing(null)} /> : null}
    </>
  );
}

function Hearing() {
  const { data, isError } = useVoice();
  const download = useSave(() => api.voice.download());
  const stop = useSave(() => api.voice.stopDownload());
  const hearing = data?.hearing;
  const share = hearing ? hearing.done / hearing.total : 0;
  return (
    <SettingsGroup title="Hearing">
      <SettingsRow
        icon={<Ear />}
        label="Speech model"
        description={
          isError
            ? "Could not load this."
            : hearing?.problem ||
              (hearing?.ready
                ? "Ready. It understands 25 European languages, on this computer."
                : hearing?.loading
                  ? `${megabytes(hearing.done)} of ${megabytes(hearing.total)} MB`
                  : `Needed for calls and meetings. ${megabytes(hearing?.total ?? 0)} MB from huggingface.co, once.`)
        }
        control={
          hearing?.ready ? (
            hearing.problem ? null : (
              <Check aria-label="Ready" className="size-4 text-success" />
            )
          ) : hearing?.loading ? (
            <Button variant="secondary" size="sm" onClick={() => stop.mutate(undefined)}>
              Stop
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              disabled={!hearing || download.isPending}
              onClick={() => download.mutate(undefined)}
            >
              Download
            </Button>
          )
        }
      >
        {hearing?.loading ? (
          <div
            role="progressbar"
            aria-label="Download"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(share * 100)}
            className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-ink/10"
          >
            <div
              className="h-full origin-left rounded-full bg-blue transition-transform duration-500 ease-out"
              style={{ transform: `scaleX(${share})` }}
            />
          </div>
        ) : null}
      </SettingsRow>
    </SettingsGroup>
  );
}

function KeyPage({ onBack }: { onBack: () => void }) {
  const [key, setKey] = useState("");
  const save = useSave(() => api.voice.setKey({ key }), onBack);
  return (
    <Subpage
      title="Connect ElevenLabs"
      description="Natural voices with a key of your own. They bill what your bots say."
      leading={<AppLogo id="elevenlabs" />}
      busy={save.isPending}
      onBack={onBack}
    >
      <Form save={save} submit="Connect" onSubmit={() => save.mutate(undefined)} onCancel={onBack}>
        <FormPart>
          <FormField
            label="Key"
            aside={<FormLink href="https://elevenlabs.io">Get a key</FormLink>}
            help={
              <>
                At ElevenLabs it is under Developers, API keys.
                <br />
                {SECRET_NOTE}
              </>
            }
            missing={!key.trim() && "Paste the key here."}
            failed={save.isError && errorText(save.error, "Could not save it.")}
          >
            {(control) => <SecretInput {...control} value={key} onValueChange={setKey} />}
          </FormField>
        </FormPart>
      </Form>
    </Subpage>
  );
}

function useSystemVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState(() => speechSynthesis.getVoices());
  useEffect(() => {
    const load = () => setVoices(speechSynthesis.getVoices());
    speechSynthesis.addEventListener("voiceschanged", load);
    return () => speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);
  return voices.filter(({ localService }) => localService);
}

function VoicePage({ bot, onBack }: { bot: Bot; onBack: () => void }) {
  const state = useVoice();
  const system = useSystemVoices();
  const kinds = (["elevenlabs", "gemini"] as const).filter((kind) => state.data?.[kind]);
  const choose = useSave((voice: Bot["voice"]) => api.voice.choose({ id: bot.id, voice }));
  return (
    <Subpage
      title={`${bot.name}'s voice`}
      description="It is used in calls. In meetings a bot can speak with an ElevenLabs or Gemini voice."
      leading={<BotAvatar look={readLook(bot.avatar, bot.id)} size={36} />}
      onBack={onBack}
    >
      <VoiceList
        kind="system"
        bot={bot}
        voices={[
          { id: "", name: "Standard" },
          ...system.map(({ name }) => ({ id: name, name: name.replace(/^Microsoft /, "") })),
        ]}
        onChoose={choose.mutate}
      />
      {kinds.map((kind) => (
        <CloudVoices key={kind} kind={kind} bot={bot} onChoose={choose.mutate} />
      ))}
    </Subpage>
  );
}

function CloudVoices(props: {
  kind: "elevenlabs" | "gemini";
  bot: Bot;
  onChoose: (voice: Bot["voice"]) => void;
}) {
  const voices = useQuery({
    queryKey: ["voices", props.kind],
    queryFn: () => api.voice.list({ kind: props.kind }),
    retry: false,
  });
  if (!voices.data) {
    return (
      <SettingsGroup title={KIND_NAME[props.kind]}>
        <SettingsRow
          label={
            <span className="text-ink-secondary">
              {voices.isError
                ? errorText(voices.error, "Could not load these voices.")
                : "Loading voices…"}
            </span>
          }
        />
      </SettingsGroup>
    );
  }
  return <VoiceList {...props} voices={voices.data} />;
}

function VoiceList({
  kind,
  bot,
  voices,
  onChoose,
}: {
  kind: Kind;
  bot: Bot;
  voices: { id: string; name: string }[];
  onChoose: (voice: Bot["voice"]) => void;
}) {
  const [playing, setPlaying] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const listen = async (name: string) => {
    setProblem("");
    setPlaying(name);
    try {
      await (kind === "system" ? sayAloud(name) : playSample(kind, name));
    } catch (error) {
      setProblem(errorText(error, "Could not play this voice."));
    } finally {
      setPlaying(null);
    }
  };
  return (
    <SettingsGroup title={KIND_NAME[kind]}>
      {voices.map((voice) => {
        const chosen = bot.voice.kind === kind && bot.voice.name === voice.id;
        return (
          <div key={voice.id} className="flex min-h-[46px] items-center gap-2 pe-3">
            <button
              type="button"
              aria-pressed={chosen}
              onClick={() => onChoose({ kind, name: voice.id })}
              className="flex min-h-[46px] min-w-0 flex-1 items-center gap-2 rounded-lg px-4 text-start text-body outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
            >
              <span className="truncate">{voice.name}</span>
              {chosen ? <Check aria-hidden="true" className="size-4 shrink-0 text-blue" /> : null}
            </button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Listen to ${voice.name}`}
              disabled={playing !== null}
              onClick={() => void listen(voice.id)}
            >
              {playing === voice.id ? <Spinner /> : <Volume2 />}
            </Button>
          </div>
        );
      })}
      {problem ? (
        <p role="alert" className="px-4 py-2.5 text-body-sm text-danger">
          {problem}
        </p>
      ) : null}
    </SettingsGroup>
  );
}

function sayAloud(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const words = new SpeechSynthesisUtterance("Hi! I'm right there. How do I sound?");
    const voice = speechSynthesis.getVoices().find((one) => one.name === name);
    if (voice) words.voice = voice;
    words.onend = () => resolve();
    words.onerror = () => reject(new Error("The voice did not start."));
    speechSynthesis.cancel();
    speechSynthesis.speak(words);
  });
}

async function playSample(kind: "elevenlabs" | "gemini", name: string): Promise<void> {
  const address = URL.createObjectURL(await api.voice.sample({ kind, name }));
  try {
    const audio = new Audio(address);
    await audio.play();
    await new Promise((resolve) => audio.addEventListener("ended", resolve, { once: true }));
  } finally {
    URL.revokeObjectURL(address);
  }
}
