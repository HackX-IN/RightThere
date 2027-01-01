// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.

import { ArrowUp, Mic, Square } from "lucide-react";
import {
  type RefObject,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, type Bot, errorText, type Thread, useSave } from "../lib/api.ts";
import { usePreference } from "../lib/preferences.ts";
import { Button } from "../ui/button.tsx";
import { ApprovalBar, useWaiting } from "./actions.tsx";
import { AddMenu } from "./add-menu.tsx";
import { AttachmentTray } from "./attachment-tray.tsx";
import {
  type Attached,
  FILE_ENDINGS,
  filesOf,
  keepFiles,
  letGo,
  MAX_FILES,
  prepare,
  useAccepts,
} from "./attachments.ts";
import { CameraDialog } from "./camera.tsx";
import { ControlBar } from "./control-bar.tsx";
import { DropZone } from "./drop-zone.tsx";
import { insertMention, mentionQuery } from "./mentions.ts";
import { linksIn, withAddresses } from "./paste-links.ts";
import { QuestionBar } from "./question-bar.tsx";
import { VoiceBar } from "./voice-bar.tsx";

const TEXT = "whitespace-pre-wrap break-words px-0.5 py-0.5 text-body-lg";
const MAX_CHARS = 32_000;
/** Long enough that looking through chats sets off nothing. */
const READ_AFTER_MS = 1_500;
const draftKey = (threadId: string) => `draft:${threadId}`;

export function Composer({
  thread,
  members,
  connected,
  fill,
  onOpenSkills,
  onOpenTools,
}: {
  thread: Thread;
  members: Bot[];
  connected: boolean;
  /** Puts a text in the box from outside. */
  fill: RefObject<((text: string) => void) | null>;
  onOpenSkills: () => void;
  onOpenTools: () => void;
}) {
  const [draft, setDraft] = useState(() => sessionStorage.getItem(draftKey(thread.id)) ?? "");
  const [caret, setCaret] = useState(draft.length);
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const listId = useId();

  // On a phone this would open the keyboard over the chat.
  useEffect(() => {
    if (matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
  }, []);

  // A model on the owner's own computer reads slowly, so it starts when they stay in a chat.
  useEffect(() => {
    const timer = setTimeout(
      () => void api.messages.prepare({ threadId: thread.id }).catch(() => {}),
      READ_AFTER_MS,
    );
    return () => clearTimeout(timer);
  }, [thread.id]);

  const update = (text: string) => {
    if (draft === "" && text !== "") {
      api.messages.prepare({ threadId: thread.id, typing: true }).catch(() => {});
    }
    setDraft(text);
    sessionStorage.setItem(draftKey(thread.id), text);
  };
  useImperativeHandle(fill, () => (text: string) => {
    update(text);
    setCaret(text.length);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(text.length, text.length);
    });
  });
  const sendWith = usePreference("send");
  const [files, setFiles] = useState(() => filesOf(thread.id));
  const changeFiles = (change: (files: Attached[]) => Attached[]) => {
    const next = change(filesOf(thread.id));
    keepFiles(thread.id, next);
    setFiles(next);
  };
  const send = useSave(async ({ text, files }: { text: string; files: Attached[] }) => {
    try {
      await api.messages.send({
        threadId: thread.id,
        text: text.trim(),
        ...(files.length > 0 && { files: files.map(({ file }) => file) }),
      });
      files.forEach(letGo);
    } catch (error) {
      // Kept here too, because the owner may have opened another chat by now.
      const key = draftKey(thread.id);
      if (!sessionStorage.getItem(key)) sessionStorage.setItem(key, text);
      if (filesOf(thread.id).length === 0) keepFiles(thread.id, files);
      throw error;
    }
  });
  const stop = useSave(() => api.messages.stop({ threadId: thread.id }));
  const running = thread.last?.status === "queued" || thread.last?.status === "running";
  const direct = thread.kind === "direct";
  const waiting = useWaiting(thread.id);
  const empty = draft.trim() === "" && files.length === 0;
  const canSend = !empty && !send.isPending && connected;

  const submit = () => {
    if (!canSend) return;
    const text = draft;
    setFileProblem("");
    update("");
    changeFiles(() => []);
    send.mutate(
      { text, files },
      {
        // Nothing the owner wrote gets lost, unless they already began the next message.
        onError: () => {
          setDraft((current) => current || text);
          setFiles(filesOf(thread.id));
        },
      },
    );
  };

  /** Read from the text box, because the owner can type while a file is being read. */
  const latest = () => input.current?.value ?? draft;
  /** Puts text where the caret is, for the menu next to the text box. */
  const insert = (text: string) => {
    const now = latest();
    const at = input.current?.selectionStart ?? now.length;
    update(now.slice(0, at) + text + now.slice(at));
    setCaret(at + text.length);
    setClosedAt(null);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(at + text.length, at + text.length);
    });
  };
  const photoPicker = useRef<HTMLInputElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const cameraPicker = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [fileProblem, setFileProblem] = useState("");
  const sees = useAccepts(members);
  const who = members.length === 1 ? (members[0]?.name ?? "This bot") : "These bots";
  const adding = useRef(Promise.resolve());
  /** One after the other, so that a small file does not overtake a large photo. */
  const addFiles = (added: File[]) => {
    adding.current = adding.current
      .then(() => addNow(added))
      .catch(() => setFileProblem("This file could not be added."));
    return adding.current;
  };
  const addNow = async (added: File[]) => {
    setFileProblem("");
    for (const file of added) {
      const ready = await prepare(file);
      if ("problem" in ready) setFileProblem(ready.problem);
      else if (ready.attached.kind !== "file" && !sees[ready.attached.kind]) {
        letGo(ready.attached);
        const what = ready.attached.kind === "image" ? "see photos" : "read PDFs";
        setFileProblem(`${who} cannot ${what}. Choose another model at the top of the chat.`);
      } else if (filesOf(thread.id).length >= MAX_FILES) {
        letGo(ready.attached);
        setFileProblem(`One message can hold ${MAX_FILES} photos and files.`);
      } else changeFiles((now) => [...now, ready.attached]);
    }
    input.current?.focus();
  };
  const picked = (target: HTMLInputElement) => {
    const chosen = [...(target.files ?? [])];
    target.value = "";
    if (chosen.length > 0) void addFiles(chosen);
  };

  /** How many files are held over the window, or null when none are. */
  const [held, setHeld] = useState<number | null>(null);
  const dropping = held !== null;
  const drop = useRef(addFiles);
  useEffect(() => {
    drop.current = addFiles;
  });
  // Anywhere in the window, because a file that misses the box would otherwise open as a page.
  useEffect(() => {
    const over = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files") || document.querySelector("[role=dialog]"))
        return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setHeld(event.dataTransfer.items.length);
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setHeld(null);
    };
    const land = (event: DragEvent) => {
      setHeld(null);
      if (!event.dataTransfer?.files.length || document.querySelector("[role=dialog]")) return;
      event.preventDefault();
      void drop.current([...event.dataTransfer.files]);
    };
    addEventListener("dragover", over);
    addEventListener("dragleave", leave);
    addEventListener("drop", land);
    return () => {
      removeEventListener("dragover", over);
      removeEventListener("dragleave", leave);
      removeEventListener("drop", land);
    };
  }, []);

  const query = thread.kind === "group" ? mentionQuery(draft, caret) : null;
  const options =
    query && query.start !== closedAt
      ? members.filter(({ name }) => name.toLowerCase().includes(query.text.toLowerCase()))
      : [];
  const picking = options.length > 0;
  const current = Math.min(active, options.length - 1);
  const pick = (bot: Bot | undefined) => {
    if (!query || !bot) return;
    const next = insertMention(draft, query, bot.name);
    update(next.text);
    setCaret(next.caret);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: measures again after every edit.
  useLayoutEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "0";
    const height = box.scrollHeight;
    box.style.height = `${height}px`;
    // Once open, it stays open until emptied, so the box does not jump while typing.
    setExpanded((open) => draft !== "" && (open || height > 30));
  }, [draft, expanded]);

  const name = thread.kind === "group" ? thread.title : (members[0]?.name ?? "");
  const second = expanded ? "order-2" : "";
  return (
    <fieldset
      aria-label="Message composer"
      className="relative z-30 mx-auto w-full max-w-[45rem] min-w-0 border-0 px-4 pt-0 pb-3.5 max-[52rem]:max-w-none"
    >
      {dropping ? <div aria-hidden="true" className="drop-wash" /> : null}
      <ControlBar />
      <QuestionBar threadId={thread.id} />
      <ApprovalBar key={waiting[0]?.id} waiting={waiting} />
      {fileProblem ? (
        <p role="alert" className="mb-2 px-1 text-body-sm text-ink-secondary">
          {fileProblem}
        </p>
      ) : null}
      {send.isError ? (
        <div role="alert" className="elevated mb-2 rounded-xl px-4 py-2.5 text-body-sm text-ink">
          {errorText(send.error, "Your message was not sent. It is still in the box below.")}
        </div>
      ) : null}
      {picking ? (
        <div
          id={listId}
          role="listbox"
          aria-label="Mentions"
          className="mb-2 max-h-80 overflow-y-auto rounded-xl border border-hairline/50 bg-menu p-1.5 shadow-popover"
        >
          {options.map((bot, index) => (
            <button
              key={bot.id}
              id={`${listId}-${index}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={index === current}
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => setActive(index)}
              onClick={() => pick(bot)}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-body ${index === current ? "bg-menu-hover" : ""}`}
            >
              <BotAvatar look={readLook(bot)} size={22} />
              <span className="truncate font-medium">{bot.name}</span>
            </button>
          ))}
        </div>
      ) : null}
      {speaking ? (
        <VoiceBar
          threadId={thread.id}
          onClose={() => {
            setSpeaking(false);
            requestAnimationFrame(() => input.current?.focus());
          }}
        />
      ) : null}
      <div
        data-expanded={expanded}
        hidden={speaking}
        className={`elevated relative z-2 grid [&[hidden]]:hidden content-end items-center p-2 shadow-composer transition-[border-radius,box-shadow] duration-[300ms,150ms] ${dropping ? "ring-2 ring-focus" : "ring-[0.5px] ring-ink/10 focus-within:ring-ink/[0.22] hover:ring-ink/[0.22]"} ${expanded ? "grid-cols-[max-content_1fr] gap-2 rounded-[18px]" : "grid-cols-[max-content_minmax(0,1fr)_max-content] gap-x-2 rounded-[22px]"}`}
      >
        <DropZone
          open={dropping}
          bots={members}
          held={held ?? 0}
          room={Math.max(0, MAX_FILES - files.length)}
        />
        {files.length > 0 ? (
          <div className="col-span-full">
            <AttachmentTray
              files={files}
              onRemove={(id) =>
                changeFiles((now) => {
                  const gone = now.find((one) => one.id === id);
                  if (gone) letGo(gone);
                  return now.filter((one) => one !== gone);
                })
              }
            />
          </div>
        ) : null}
        <AddMenu
          members={members}
          sees={sees}
          full={files.length >= MAX_FILES}
          className={second}
          onCamera={() =>
            // A phone has a better camera app than we could draw.
            matchMedia("(pointer: coarse)").matches
              ? cameraPicker.current?.click()
              : setCamera(true)
          }
          onPhotos={() => photoPicker.current?.click()}
          onFiles={() => filePicker.current?.click()}
          onMention={
            thread.kind === "group"
              ? () => insert(draft === "" || /\s$/.test(draft) ? "@" : " @")
              : undefined
          }
          onSkills={onOpenSkills}
          onConnectApps={onOpenTools}
        />
        <input
          ref={cameraPicker}
          type="file"
          hidden
          accept="image/*"
          capture="environment"
          aria-label="Take a photo"
          onChange={({ target }) => picked(target)}
        />
        <input
          ref={photoPicker}
          type="file"
          hidden
          multiple
          accept="image/*"
          aria-label="Photos"
          onChange={({ target }) => picked(target)}
        />
        <input
          ref={filePicker}
          type="file"
          hidden
          multiple
          accept={`${sees.pdf ? ".pdf," : ""}${FILE_ENDINGS}`}
          aria-label="Files"
          onChange={({ target }) => picked(target)}
        />
        <textarea
          ref={input}
          value={draft}
          rows={1}
          dir="auto"
          name="chat-message"
          autoComplete="off"
          placeholder={waiting.length ? "Allow or deny it above first" : `Message ${name}`}
          aria-label={`Message ${name}`}
          role="combobox"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={picking}
          aria-controls={picking ? listId : undefined}
          aria-activedescendant={picking ? `${listId}-${current}` : undefined}
          maxLength={MAX_CHARS}
          onChange={(event) => {
            update(event.target.value);
            setCaret(event.target.selectionStart);
            setActive(0);
          }}
          onPaste={(event) => {
            const pasted = [...event.clipboardData.files];
            // Word and Excel add a picture of the text that they copy. The text is what is meant.
            if (pasted.length > 0 && !event.clipboardData.types.includes("text/plain")) {
              event.preventDefault();
              return void addFiles(pasted);
            }
            const plain = event.clipboardData.getData("text/plain");
            const html = event.clipboardData.getData("text/html");
            const text = html ? withAddresses(plain, linksIn(html)) : plain;
            if (text === plain) return;
            // Deprecated, and still the only way to insert text that the owner can undo.
            if (document.execCommand("insertText", false, text)) event.preventDefault();
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (picking) {
              const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
              if (step) {
                event.preventDefault();
                return setActive((current + step + options.length) % options.length);
              }
              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                return pick(options[current]);
              }
              if (event.key === "Escape") {
                event.preventDefault();
                return setClosedAt(query?.start ?? null);
              }
            }
            const chosen = sendWith === "enter" ? !event.shiftKey : event.ctrlKey || event.metaKey;
            if (event.key === "Enter" && chosen) {
              event.preventDefault();
              submit();
            }
            if (event.key === "Escape" && running) stop.mutate(undefined);
          }}
          className={`${TEXT} ${expanded ? "order-1 col-span-2 px-1.5" : ""} block max-h-50 min-h-[24px] w-full resize-none overflow-y-auto bg-transparent outline-none placeholder-shown:text-ellipsis placeholder-shown:whitespace-nowrap placeholder-shown:overflow-hidden placeholder:text-placeholder`}
        />
        <div className={`flex items-center gap-2 justify-self-end ${expanded ? "order-3" : ""}`}>
          {empty ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Record a voice message"
              disabled={!connected}
              onClick={() => setSpeaking(true)}
            >
              <Mic />
            </Button>
          ) : null}
          {running && empty ? (
            <Button
              variant={direct ? "bot" : "default"}
              size="icon-sm"
              aria-label="Stop"
              disabled={stop.isPending}
              onClick={() => stop.mutate(undefined)}
            >
              <Square size={10} strokeWidth={0} fill="currentColor" />
            </Button>
          ) : (
            <Button
              variant={direct ? "bot" : "default"}
              size="icon-sm"
              aria-label="Send"
              disabled={!canSend}
              onClick={submit}
            >
              <ArrowUp strokeWidth={2.2} />
            </Button>
          )}
        </div>
      </div>
      {camera ? (
        <CameraDialog
          onClose={() => setCamera(false)}
          onPhoto={(photo) => {
            setCamera(false);
            void addFiles([photo]);
          }}
        />
      ) : null}
    </fieldset>
  );
}
