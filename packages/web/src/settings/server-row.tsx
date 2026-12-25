import { Server } from "lucide-react";
import { useState } from "react";
import { useSave } from "../lib/api.ts";
import { desktop, onThisComputer } from "../lib/desktop.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { addressProblem, Form, FormField, FormPart, SecretInput } from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { SettingsRow } from "./rows.tsx";
import { Subpage } from "./subpage.tsx";

/** Says where the bots are, and in the desktop app switches between this computer and a server. */
export function ServerRow() {
  const [asking, setAsking] = useState(false);
  const back = useSave(async () => desktop?.openThisComputer());
  return (
    <>
      <SettingsRow
        label="Where your bots live"
        description={
          onThisComputer
            ? "On this computer. Nothing is stored anywhere else."
            : `On your server, ${location.host}.`
        }
        control={
          !desktop ? null : onThisComputer ? (
            <Button variant="secondary" size="sm" onClick={() => setAsking(true)}>
              Use my server
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              disabled={back.isPending}
              onClick={() => back.mutate(undefined)}
            >
              Use this computer
            </Button>
          )
        }
      />
      {asking ? <ServerPage onBack={() => setAsking(false)} /> : null}
    </>
  );
}

function ServerPage({ onBack }: { onBack: () => void }) {
  const [address, setAddress] = useState("");
  const [key, setKey] = useState("");
  const connect = useSave(async () => {
    const problem = await desktop?.openServer(address, key);
    if (problem) throw new Error(problem);
  });
  return (
    <Subpage
      title="Use my server"
      description="Bots on this computer stop until you switch back. Nothing is moved or deleted."
      leading={<AppLogo fallback={Server} />}
      busy={connect.isPending}
      onBack={onBack}
    >
      <Form
        save={connect}
        submit="Connect"
        problem={connect.isError && connect.error.message}
        onSubmit={() => connect.mutate(undefined)}
        onCancel={onBack}
      >
        <FormPart>
          <FormField
            label="Address"
            missing={!address.trim() && "Enter the address of your server."}
            problem={addressProblem(address, "https://bots.example.com")}
          >
            {(control) => (
              <Input
                {...control}
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://bots.example.com"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              />
            )}
          </FormField>
          <FormField
            label="Access key"
            help="It is in the file access-token on your server."
            missing={!key.trim() && "Enter the access key of your server."}
          >
            {(control) => <SecretInput {...control} value={key} onValueChange={setKey} />}
          </FormField>
        </FormPart>
      </Form>
    </Subpage>
  );
}
