import { ArrowLeft, ArrowRight, Globe, Hand, Maximize2, Minimize2, RotateCw } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "../ui/button.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { BrowserClient, type BrowserState } from "./browser-client.ts";

const MOVE_MS = 40;
const BUTTONS = ["left", "middle", "right"];
/** Keys that stay with this page, so that the keyboard never gets stuck in the picture. */
const OURS = new Set(["F6", "F11", "F12"]);

/** A bot's own browser, live. The owner watches, or takes over and hands it back. */
export function BrowserView({
  bot,
  start,
  searching,
}: {
  bot: { id: string; name: string };
  /** The owner asked for it, so it opens and is theirs to use at once. */
  start: boolean;
  /** A search needs no page yet, so there is nothing to show for a moment. */
  searching: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const client = useRef<BrowserClient | null>(null);
  const handBack = useRef<HTMLButtonElement>(null);
  const pressed = useRef(new Set<string>());
  const lastMove = useRef(0);
  const [state, setState] = useState<BrowserState | null>(null);
  const [tries, setTries] = useState(0);
  const frame = useRef<HTMLElement>(null);
  const [large, setLarge] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `tries` connects anew.
  useEffect(() => {
    if (!canvas.current) return;
    const made = new BrowserClient(bot.id, canvas.current, setState);
    client.current = made;
    return () => made.close();
  }, [bot.id, tries]);

  const send = (input: Record<string, unknown>) => client.current?.send(input);
  const open = () => {
    send({ type: "open" });
    send({ type: "control", on: true });
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per request of the owner.
  useEffect(() => {
    if (start) open();
  }, [start, bot.id]);

  // Above everything, without a second picture: the panel around it cuts off what is larger.
  useEffect(() => {
    if (!large) return;
    const element = frame.current;
    element?.setAttribute("popover", "manual");
    element?.showPopover();
    return () => element?.removeAttribute("popover");
  }, [large]);

  const control = state?.control ?? false;
  const phase = state?.phase ?? "connecting";
  const place = (event: { clientX: number; clientY: number }) => {
    const box = canvas.current?.getBoundingClientRect();
    if (!box?.width || !box.height) return { x: 0, y: 0 };
    const part = (value: number) => Math.min(1, Math.max(0, value));
    return {
      x: part((event.clientX - box.left) / box.width),
      y: part((event.clientY - box.top) / box.height),
    };
  };

  // React listens to the wheel passively, and then the panel would scroll along.
  useEffect(() => {
    const element = canvas.current;
    if (!element || !control) return;
    const scroll = (event: WheelEvent) => {
      event.preventDefault();
      const clamp = (value: number) => Math.min(5000, Math.max(-5000, value));
      const box = element.getBoundingClientRect();
      client.current?.send({
        type: "wheel",
        x: Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)),
        y: Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)),
        dx: clamp(event.deltaX),
        dy: clamp(event.deltaY),
      });
    };
    element.addEventListener("wheel", scroll, { passive: false });
    return () => element.removeEventListener("wheel", scroll);
  }, [control]);

  const press = (event: React.KeyboardEvent, down: boolean) => {
    // Nothing typed into the page may also work as a shortcut of this app.
    event.stopPropagation();
    if (!control || event.nativeEvent.isComposing) return;
    const { key } = event;
    if (OURS.has(key)) {
      if (key === "F6" && down) {
        event.preventDefault();
        handBack.current?.focus();
      }
      return;
    }
    // The text comes with the paste itself, because the page has a clipboard of its own.
    if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === "v") return;
    event.preventDefault();
    // On many keyboards signs such as @ are typed with AltGr, which also reports Ctrl and Alt.
    if (down && key.length === 1 && event.getModifierState("AltGraph")) {
      return send({ type: "text", text: key });
    }
    if (down) pressed.current.add(key);
    else pressed.current.delete(key);
    send({ type: down ? "keydown" : "keyup", key });
  };
  const releaseKeys = () => {
    for (const key of pressed.current) send({ type: "keyup", key });
    pressed.current.clear();
  };
  const mouse = (event: React.MouseEvent, type: "down" | "up") => {
    if (!control) return;
    const button = BUTTONS[event.button];
    if (!button) return;
    send({ type, ...place(event), button, clicks: Math.min(3, Math.max(1, event.detail)) });
  };

  const go = (event: FormEvent) => {
    event.preventDefault();
    if (typed?.trim()) send({ type: "go", address: typed.trim() });
    setTyped(null);
    canvas.current?.focus();
  };

  return (
    <section
      ref={frame}
      onKeyDown={(event) => {
        if (!large || event.key !== "Escape") return;
        event.preventDefault();
        setLarge(false);
      }}
      aria-label={`${bot.name}'s browser`}
      className={`overflow-hidden rounded-2xl border-[0.5px] border-edge bg-elevated text-ink backdrop:bg-black/50 ${large ? "fixed inset-0 m-auto h-fit w-[min(95vw,calc((95vh-5.5rem)*1.488))] shadow-2xl" : ""}`}
    >
      <div className="flex items-center gap-0.5 p-1.5">
        {[
          { type: "back", label: "Back", icon: <ArrowLeft /> },
          { type: "forward", label: "Forward", icon: <ArrowRight /> },
          { type: "reload", label: "Reload", icon: <RotateCw /> },
        ].map(({ type, label, icon }) => (
          <Button
            key={type}
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            disabled={!control || phase !== "open"}
            onClick={() => send({ type })}
          >
            {icon}
          </Button>
        ))}
        <form onSubmit={go} className="min-w-0 flex-1 px-1">
          <input
            aria-label="Address"
            spellCheck={false}
            autoComplete="off"
            readOnly={!control}
            value={typed ?? state?.address ?? ""}
            placeholder={phase === "open" ? "Type an address" : ""}
            onChange={(event) => setTyped(event.target.value)}
            onFocus={(event) => event.target.select()}
            onBlur={() => setTyped(null)}
            className="h-7 w-full truncate rounded-full bg-ink/[0.06] px-3 text-body-sm text-ink outline-none placeholder:text-ink-tertiary read-only:text-ink-secondary focus-visible:outline-2 focus-visible:outline-focus"
          />
        </form>
        {phase === "open" ? (
          <Button
            ref={handBack}
            variant={control ? "default" : "secondary"}
            size="sm"
            onClick={() => {
              releaseKeys();
              send({ type: "control", on: !control });
              if (!control) canvas.current?.focus();
            }}
          >
            <Hand />
            {control ? "Hand back" : "Take over"}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={large ? "Make smaller" : "Make larger"}
          onClick={() => setLarge(!large)}
        >
          {large ? <Minimize2 /> : <Maximize2 />}
        </Button>
      </div>
      <div className="relative aspect-[1280/860] bg-ink/[0.04]">
        {/* biome-ignore lint/a11y/noInteractiveElementToNoninteractiveRole: the picture is a whole web page. */}
        <canvas
          ref={canvas}
          role="application"
          tabIndex={control ? 0 : -1}
          aria-label={state?.title || "Web page"}
          aria-description={control ? "Press F6 to leave the page." : undefined}
          onMouseMove={(event) => {
            if (!control || event.timeStamp - lastMove.current < MOVE_MS) return;
            lastMove.current = event.timeStamp;
            send({ type: "move", ...place(event) });
          }}
          onMouseDown={(event) => {
            canvas.current?.focus();
            mouse(event, "down");
          }}
          onMouseUp={(event) => mouse(event, "up")}
          onContextMenu={(event) => event.preventDefault()}
          onKeyDown={(event) => press(event, true)}
          onKeyUp={(event) => press(event, false)}
          onPaste={(event) => {
            const text = event.clipboardData.getData("text/plain").slice(0, 10_000);
            if (control && text) send({ type: "text", text });
          }}
          onBlur={releaseKeys}
          className={`size-full transition-opacity duration-200 focus:outline-none ${phase === "open" && state?.drawn ? "opacity-100" : "opacity-0"} ${control ? "cursor-default" : "pointer-events-none"}`}
        />
        {phase === "open" && state?.drawn ? null : (
          <div className="absolute inset-0 grid place-items-center p-4 text-center">
            {phase === "closed" ? (
              <div className="grid justify-items-center gap-3">
                {searching ? (
                  <Spinner className="size-6 text-ink-secondary" />
                ) : (
                  <Globe aria-hidden="true" className="size-7 text-ink-tertiary" />
                )}
                <p className="text-body-sm text-ink-secondary">
                  {state?.problem ||
                    (searching ? "Searching the web…" : `${bot.name}'s browser is closed.`)}
                </p>
                {searching ? null : (
                  <Button variant="secondary" size="sm" onClick={open}>
                    Open it
                  </Button>
                )}
              </div>
            ) : phase === "lost" ? (
              <div className="grid justify-items-center gap-3">
                <p className="text-body-sm text-ink-secondary">
                  {state?.problem || "The live picture stopped."}
                </p>
                <Button variant="secondary" size="sm" onClick={() => setTries((n) => n + 1)}>
                  Show again
                </Button>
              </div>
            ) : (
              <Spinner />
            )}
          </div>
        )}
      </div>
      <p role="status" className="px-3 py-2 text-label text-ink-secondary">
        {phase === "open" && state?.problem
          ? state.problem
          : control
            ? `You are in control. ${bot.name} waits until you hand it back.`
            : phase === "open"
              ? `You are watching. Take over to sign in to a site or to help.`
              : `Only ${bot.name} uses this browser, with sign-ins of its own.`}
      </p>
    </section>
  );
}
