// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { type LucideIcon, Pencil } from "lucide-react";
import { type ReactNode, useState } from "react";
import { errorText, useSave } from "../lib/api.ts";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog.tsx";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Form, FormField, FormPart, PlainForms } from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { Textarea } from "../ui/textarea.tsx";

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  busy,
  failed,
  onCancel,
  onConfirm,
}: {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  busy: boolean;
  failed: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {failed ? (
          <p role="alert" className="text-body-sm text-destructive">
            That did not work. Nothing was changed.
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** One thing to write: a name, or with `long` a sentence or two. */
export function RenameDialog({
  title,
  description = "The name in your list of chats.",
  icon = Pencil,
  label = "Name",
  placeholder,
  value,
  long,
  maxLength,
  onClose,
  onSave,
}: {
  title: string;
  description?: string;
  icon?: LucideIcon;
  label?: string;
  placeholder?: string;
  value: string;
  long?: boolean;
  maxLength: number;
  onClose: () => void;
  onSave: (value: string) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState(value);
  const save = useSave(onSave, onClose);
  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent showCloseButton={false} className="sm:max-w-[420px]">
        <DialogHeader className="flex-row items-center gap-3">
          <AppLogo fallback={icon} />
          <div className="min-w-0 flex-1">
            <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </div>
        </DialogHeader>
        <PlainForms value={true}>
          <Form
            save={save}
            submit="Save"
            problem={save.isError && errorText(save.error, "Could not save that.")}
            onSubmit={() => save.mutate(draft.trim())}
            onCancel={onClose}
          >
            <FormPart>
              <FormField label={label} missing={!draft.trim() && "Write something first."}>
                {(control) =>
                  long ? (
                    <Textarea
                      {...control}
                      // One row, so that Enter saves.
                      rows={1}
                      className="max-h-60 min-h-20 resize-none"
                      placeholder={placeholder}
                      maxLength={maxLength}
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                    />
                  ) : (
                    <Input
                      {...control}
                      autoComplete="off"
                      placeholder={placeholder}
                      maxLength={maxLength}
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                    />
                  )
                }
              </FormField>
            </FormPart>
          </Form>
        </PlainForms>
      </DialogContent>
    </Dialog>
  );
}
