import { useId, useState } from "react";
import { useSave } from "../lib/api.ts";
import { desktop, onThisComputer } from "../lib/desktop.ts";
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
import { SettingsRow } from "./rows.tsx";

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
            <Button variant="outline" size="sm" onClick={() => setAsking(true)}>
              Use my server
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={back.isPending}
              onClick={() => back.mutate(undefined)}
            >
              Use this computer
            </Button>
          )
        }
      />
      <ServerDialog open={asking} onClose={() => setAsking(false)} />
    </>
  );
}

function ServerDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const id = useId();
  const [address, setAddress] = useState("");
  const [key, setKey] = useState("");
  const connect = useSave(async () => {
    const problem = await desktop?.openServer(address, key);
    if (problem) throw new Error(problem);
  });
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="sm:max-w-md">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            connect.mutate(undefined);
          }}
        >
          <DialogHeader>
            <DialogTitle>Use my server</DialogTitle>
            <DialogDescription>
              Bots on this computer stop until you switch back. Nothing is moved or deleted.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={`${id}-address`}>Address</FieldLabel>
            <Input
              id={`${id}-address`}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder="https://bots.example.com"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-key`}>Access key</FieldLabel>
            <Input
              id={`${id}-key`}
              type="password"
              autoComplete="off"
              value={key}
              onChange={(event) => setKey(event.target.value)}
            />
          </Field>
          {connect.isError ? (
            <p role="alert" className="text-body-sm text-destructive">
              {connect.error.message}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!address.trim() || !key.trim() || connect.isPending}>
              Connect
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
