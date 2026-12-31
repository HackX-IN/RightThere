import { useQuery } from "@tanstack/react-query";
import { AudioLines, Check, Ear, Volume2 } from "lucide-react";
import { useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, type Bot, errorText, useBots, useSave, useVoice } from "../lib/api.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { Form, FormField, FormLink, FormPart, SECRET_NOTE, SecretInput } from "../ui/form.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { SettingsGroup, SettingsListRow, SettingsRow } from "./rows.tsx";
import { Subpage } from "./subpage.tsx";
import { TalkSettings } from "./talk.tsx";

type Kind = Bot["voice"]["kind"];
const KIND_NAME: Record<Kind, string> = {
  system: "On this computer",
  elevenlabs: "ElevenLabs",
  gemini: "Gemini",
};
const megabytes = (bytes: number) => Math.round(bytes / 1_000_000);

export function VoiceSettings({ onModels }: { onModels: () => void }) {
  const state = useVoice();
  const bots = useBots();
  const [choosing, setChoosing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const removeKey = useSave(() => api.voice.setKey({ key: "" }));
  const bot = bots.data?.find(({ id }) => id === choosing);
  return (
    <>
      <SettingsGroup title="On this computer">
        <ModelRow
          model="hearing"
          label="Speech model"
          icon={<Ear />}
          ready="Ready. It understands English, Hindi and Tamil, on this computer."
          missing={(size) =>
            `Needed for voice messages and meetings. ${size} MB from huggingface.co, once.`
          }
        />
        <ModelRow
          model="speaking"
          label="Voice model"
          icon={<AudioLines />}
          ready="Ready. Your bots speak English and Hindi on this computer. Tamil needs a Gemini or ElevenLabs key, and that text is sent to the service."
          missing={(size) =>
            `Lets a bot speak to you and in meetings without a key, in English and Hindi. ${size} MB from huggingface.co, once. Its licence (OpenRAIL-M) forbids harmful uses.`
          }
        />
      </SettingsGroup>
      <TalkSettings />
      <SettingsGroup title="How your bots sound">
        {bots.data?.map((one) => (
          <SettingsListRow
            key={one.id}
            leading={<BotAvatar look={readLook(one.avatar, one.id)} size={32} />}
            label={one.name}
            onClick={() => setChoosing(one.id)}
          >
            <span className="min-w-20 shrink-[3] truncate text-end text-body-sm text-ink-secondary">
              {one.voice.kind === "system" && !state.data?.speaking.ready
                ? "No voice yet"
                : KIND_NAME[one.voice.kind]}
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

type Model = "hearing" | "speaking";

/** One model that the owner downloads: what it is for, and how far it is. */
function ModelRow({
  model,
  label,
  icon,
  ready,
  missing,
}: {
  model: Model;
  label: string;
  icon: React.ReactNode;
  ready: string;
  missing: (size: number) => string;
}) {
  const { data, isError } = useVoice();
  const download = useSave(() => api.voice.download({ model }));
  const stop = useSave(() => api.voice.stopDownload({ model }));
  const state = data?.[model];
  const share = state ? state.done / state.total : 0;
  return (
    <SettingsRow
      icon={icon}
      label={label}
      description={
        isError
          ? "Could not load this."
          : state?.problem ||
            (state?.ready
              ? ready
              : state?.loading
                ? `${megabytes(state.done)} of ${megabytes(state.total)} MB`
                : missing(megabytes(state?.total ?? 0)))
      }
      control={
        state?.ready ? (
          state.problem ? null : (
            <Check aria-label="Ready" className="size-4 text-success" />
          )
        ) : state?.loading ? (
          <Button variant="secondary" size="sm" onClick={() => stop.mutate(undefined)}>
            Stop
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            aria-label={`Download the ${label.toLowerCase()}`}
            disabled={!state || download.isPending}
            onClick={() => download.mutate(undefined)}
          >
            Download
          </Button>
        )
      }
    >
      {state?.loading ? (
        <div
          role="progressbar"
          aria-label={`Downloading the ${label.toLowerCase()}`}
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
                At ElevenLabs it is under Developers, API keys. A limited key needs Text to Speech,
                and Voices for reading.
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

function VoicePage({ bot, onBack }: { bot: Bot; onBack: () => void }) {
  const state = useVoice();
  const local = state.data?.speaking;
  const kinds = (["elevenlabs", "gemini"] as const).filter((kind) => state.data?.[kind]);
  const choose = useSave((voice: Bot["voice"]) => api.voice.choose({ id: bot.id, voice }));
  return (
    <Subpage
      title={`${bot.name}'s voice`}
      description="A bot speaks with it in meetings, and when you talk to it."
      leading={<BotAvatar look={readLook(bot.avatar, bot.id)} size={36} />}
      onBack={onBack}
    >
      {local?.ready ? (
        <VoiceList
          kind="system"
          bot={bot}
          voices={local.voices}
          fallback={local.voices[0]?.id}
          onChoose={choose.mutate}
        />
      ) : (
        <p className="px-4 text-body-sm text-ink-secondary">
          Download the voice model to use a voice on this computer.
        </p>
      )}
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
  fallback,
  onChoose,
}: {
  kind: Kind;
  bot: Bot;
  voices: { id: string; name: string }[];
  /** Shown as chosen when the bot's stored name is none of these. */
  fallback?: string | undefined;
  onChoose: (voice: Bot["voice"]) => void;
}) {
  const [playing, setPlaying] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const listen = async (name: string) => {
    setProblem("");
    setPlaying(name);
    try {
      await playSample(kind, name);
    } catch (error) {
      setProblem(errorText(error, "Could not play this voice."));
    } finally {
      setPlaying(null);
    }
  };
  return (
    <SettingsGroup title={KIND_NAME[kind]}>
      {voices.map((voice) => {
        const known = voices.some(({ id }) => id === bot.voice.name);
        const chosen = bot.voice.kind === kind && voice.id === (known ? bot.voice.name : fallback);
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

async function playSample(kind: Kind, name: string): Promise<void> {
  const address = URL.createObjectURL(await api.voice.sample({ kind, name }));
  try {
    const audio = new Audio(address);
    await audio.play();
    await new Promise((resolve) => audio.addEventListener("ended", resolve, { once: true }));
  } finally {
    URL.revokeObjectURL(address);
  }
}
