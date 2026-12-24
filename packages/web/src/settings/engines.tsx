// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useQueryClient } from "@tanstack/react-query";
import { Check, KeyRound, Server, SquareTerminal } from "lucide-react";
import { useId, useState } from "react";
import { api, type EngineInfo, errorText, useEngines, useSave } from "../lib/api.ts";
import { PROVIDERS, providerName } from "../lib/providers.ts";
import { ConfirmDialog } from "../shell/dialogs.tsx";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Field, FieldLabel } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { SettingsGroup, SettingsRow } from "./rows.tsx";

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
  return (
    <>
      <SettingsGroup
        title={short ? undefined : "Your plans"}
        action={
          <Button
            variant="secondary"
            size="sm"
            disabled={engines.isFetching}
            onClick={() => void refresh()}
          >
            {engines.isFetching ? <Spinner /> : null}
            Check again
          </Button>
        }
      >
        {own?.map((info) => (
          <SettingsRow
            key={info.engine}
            icon={<SquareTerminal />}
            label={providerName(info.engine)}
            description={describe(info)}
            control={<State ready={info.state === "ready"} />}
          />
        ))}
        {engines.data ? null : (
          <SettingsRow label={engines.isError ? "Could not check your models." : "Checking…"} />
        )}
      </SettingsGroup>
      {keyed.length && !all ? (
        <Button variant="ghost" size="sm" className="mt-3" onClick={() => setAll(true)}>
          Use a key or a local model instead
        </Button>
      ) : null}
      {keyed.length && all ? (
        <SettingsGroup title="Keys and local models" {...(short && { className: "mt-6" })}>
          {keyed.map((info) => (
            <SettingsRow
              key={info.engine}
              icon={info.engine === "local" ? <Server /> : <KeyRound />}
              label={providerName(info.engine)}
              description={describe(info)}
              control={
                info.state === "signed_out" ? (
                  <Button variant="secondary" size="sm" onClick={() => setConnecting(info.engine)}>
                    Connect
                  </Button>
                ) : (
                  <span className="flex items-center gap-3">
                    <State ready={info.state === "ready"} />
                    <Button variant="secondary" size="sm" onClick={() => setRemoving(info.engine)}>
                      Remove
                    </Button>
                  </span>
                )
              }
            />
          ))}
        </SettingsGroup>
      ) : null}
      {keyed.length && all ? (
        <p className="mt-2 px-4 text-label text-ink-secondary">
          Optional. Providers bill a key by use, apart from any plan.
        </p>
      ) : null}
      {connecting ? (
        <ConnectDialog
          engine={connecting}
          onClose={() => setConnecting(null)}
          onConnected={() => {
            setConnecting(null);
            void refresh();
          }}
        />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title={`Remove ${providerName(removing)}?`}
          description="Bots that use it stop answering until you connect it again or pick another model."
          confirmLabel="Remove"
          busy={disconnect.isPending}
          failed={disconnect.isError}
          onCancel={() => setRemoving(null)}
          onConfirm={() => disconnect.mutate(removing)}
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

function ConnectDialog({
  engine,
  onClose,
  onConnected,
}: {
  engine: string;
  onClose: () => void;
  onConnected: () => void;
}) {
  const id = useId();
  const local = engine === "local";
  const [address, setAddress] = useState("http://localhost:11434/v1");
  const [key, setKey] = useState("");
  const connect = useSave(
    () => api.engines.connect({ engine, key, ...(local && { address }) }),
    onConnected,
  );
  return (
    <Dialog open onOpenChange={(open) => !open && !connect.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            connect.mutate(undefined);
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {local ? "Connect a local model" : `Connect ${providerName(engine)}`}
            </DialogTitle>
            <DialogDescription>
              {local
                ? "Chats go to this server and nowhere else."
                : `${PROVIDERS[engine]?.hint}. It is stored encrypted and never shown again. ${providerName(engine)} bills what your bots use.`}
            </DialogDescription>
          </DialogHeader>
          {local ? (
            <Field>
              <FieldLabel htmlFor={`${id}-address`}>Address</FieldLabel>
              <Input
                id={`${id}-address`}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              />
            </Field>
          ) : null}
          <Field>
            <FieldLabel htmlFor={`${id}-key`}>{local ? "Key (optional)" : "Key"}</FieldLabel>
            <Input
              id={`${id}-key`}
              type="password"
              autoFocus={!local}
              autoComplete="off"
              value={key}
              onChange={(event) => setKey(event.target.value)}
            />
          </Field>
          {connect.isError ? (
            <p role="alert" className="text-body-sm text-danger">
              {errorText(connect.error, "Could not save it.")}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={connect.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!(local ? address.trim() : key.trim()) || connect.isPending}
            >
              Connect
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
