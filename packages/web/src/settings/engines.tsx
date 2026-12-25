// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useQueryClient } from "@tanstack/react-query";
import { Check, Server } from "lucide-react";
import { useState } from "react";
import { api, type EngineInfo, errorText, useEngines, useSave } from "../lib/api.ts";
import { PROVIDERS, providerName } from "../lib/providers.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import {
  addressProblem,
  Form,
  FormField,
  FormLink,
  FormPart,
  SECRET_NOTE,
  SecretInput,
} from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { SettingsGroup, SettingsRow } from "./rows.tsx";
import { Subpage } from "./subpage.tsx";

function describe(info: EngineInfo): string {
  const provider = PROVIDERS[info.engine];
  switch (info.state) {
    case "ready":
      if (!provider?.cli) return "Connected";
      return `Signed in${info.plan ? `, ${info.plan} plan` : ""}. Version ${info.version}`;
    case "signed_out":
      return provider?.cli?.signIn ?? provider?.hint ?? "Not connected";
    case "not_installed":
      return provider?.cli?.install ?? "Not installed";
    case "error":
      return info.message;
  }
}

/** Codex is an app of OpenAI. */
function EngineLogo({ engine }: { engine: string }) {
  return <AppLogo id={engine === "codex" ? "openai" : engine} fallback={Server} />;
}

/** `short` keeps the optional providers folded away, for the first run. */
export function EngineRows({ short = false }: { short?: boolean }) {
  const engines = useEngines();
  const [all, setAll] = useState(!short);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const queries = useQueryClient();
  const refresh = () =>
    Promise.all([
      queries.invalidateQueries({ queryKey: ["engines"] }),
      queries.invalidateQueries({ queryKey: ["models"] }),
    ]);
  const disconnect = useSave(
    (engine: string) => api.engines.disconnect({ engine }),
    () => {
      setRemoving(null);
      void refresh();
    },
  );
  const own = engines.data?.filter(({ engine }) => PROVIDERS[engine]?.cli);
  const keyed = engines.data?.filter(({ engine }) => !PROVIDERS[engine]?.cli) ?? [];
  const check = (
    <Button
      variant="secondary"
      size="sm"
      disabled={engines.isFetching}
      onClick={() => void refresh()}
    >
      {engines.isFetching ? <Spinner /> : null}
      Check again
    </Button>
  );
  return (
    <>
      <SettingsGroup title={short ? undefined : "Your plans"} action={short ? undefined : check}>
        {own?.map((info) => (
          <SettingsRow
            key={info.engine}
            leading={<EngineLogo engine={info.engine} />}
            label={providerName(info.engine)}
            description={describe(info)}
            control={<State ready={info.state === "ready"} />}
          />
        ))}
        {engines.data ? null : (
          <SettingsRow label={engines.isError ? "Could not check your models." : "Checking…"} />
        )}
      </SettingsGroup>
      {short ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          {keyed.length && !all ? (
            <Button variant="ghost" size="sm" onClick={() => setAll(true)}>
              Use a key or a local model
            </Button>
          ) : (
            <span />
          )}
          {check}
        </div>
      ) : null}
      {keyed.length && all ? (
        <SettingsGroup title="Keys and local models" {...(short && { className: "mt-6" })}>
          {keyed.map((info) => (
            <ConfirmInline
              key={info.engine}
              asking={removing === info.engine}
              question={`Remove ${providerName(info.engine)}?`}
              description="Bots that use it stop answering until you pick another model."
              confirmLabel="Remove"
              className="px-4 py-2.5"
              busy={disconnect.isPending}
              failed={disconnect.isError}
              onCancel={() => setRemoving(null)}
              onConfirm={() => disconnect.mutate(info.engine)}
            >
              <SettingsRow
                leading={<EngineLogo engine={info.engine} />}
                label={providerName(info.engine)}
                description={describe(info)}
                control={
                  info.state === "signed_out" ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setConnecting(info.engine)}
                    >
                      Connect
                    </Button>
                  ) : (
                    <span className="flex items-center gap-3">
                      <State ready={info.state === "ready"} />
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setRemoving(info.engine)}
                      >
                        Remove
                      </Button>
                    </span>
                  )
                }
              />
            </ConfirmInline>
          ))}
        </SettingsGroup>
      ) : null}
      {keyed.length && all ? (
        <p className="mt-2 px-4 text-label text-ink-secondary">
          Optional. Providers bill a key by use, apart from any plan.
        </p>
      ) : null}
      {connecting ? (
        <ConnectPage
          engine={connecting}
          onBack={() => setConnecting(null)}
          onConnected={() => {
            setConnecting(null);
            void refresh();
          }}
        />
      ) : null}
    </>
  );
}

function State({ ready }: { ready: boolean }) {
  return ready ? (
    <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-success/12 px-2 text-label font-medium text-success">
      <Check aria-hidden="true" className="size-3" />
      Ready
    </span>
  ) : (
    <span className="inline-flex h-[22px] items-center rounded-full bg-warning/12 px-2 text-label font-medium text-warning">
      Needs you
    </span>
  );
}

/** Where each provider hands out its keys. */
const KEY_PAGES: Record<string, string> = {
  anthropic: "https://platform.claude.com",
  openai: "https://platform.openai.com",
  gemini: "https://aistudio.google.com",
  openrouter: "https://openrouter.ai",
};

function ConnectPage({
  engine,
  onBack,
  onConnected,
}: {
  engine: string;
  onBack: () => void;
  onConnected: () => void;
}) {
  const local = engine === "local";
  const [address, setAddress] = useState("http://localhost:11434/v1");
  const [key, setKey] = useState("");
  const connect = useSave(
    () => api.engines.connect({ engine, key, ...(local && { address }) }),
    onConnected,
  );
  const failed = connect.isError && errorText(connect.error, "Could not save it.");
  const page = KEY_PAGES[engine];
  return (
    <Subpage
      title={local ? "Connect a local model" : `Connect ${providerName(engine)}`}
      description={
        local
          ? "Ollama, LM Studio or any server like them. Chats go there and nowhere else."
          : `With a key of your own. ${providerName(engine)} bills what your bots use.`
      }
      leading={<EngineLogo engine={engine} />}
      busy={connect.isPending}
      onBack={onBack}
    >
      <Form
        save={connect}
        submit="Connect"
        onSubmit={() => connect.mutate(undefined)}
        onCancel={onBack}
      >
        <FormPart>
          {local ? (
            <FormField
              label="Address"
              help="This one is right for Ollama on this computer."
              missing={!address.trim() && "Enter the address of the server."}
              problem={addressProblem(address, "http://localhost:11434/v1")}
              failed={failed}
            >
              {(control) => (
                <Input
                  {...control}
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                />
              )}
            </FormField>
          ) : null}
          <FormField
            label="Key"
            optional={local}
            aside={page ? <FormLink href={page}>Get a key</FormLink> : null}
            help={local ? "Only when your server asks for one." : SECRET_NOTE}
            missing={!local && !key.trim() && "Paste the key here."}
            failed={!local && failed}
          >
            {(control) => <SecretInput {...control} value={key} onValueChange={setKey} />}
          </FormField>
        </FormPart>
      </Form>
    </Subpage>
  );
}
