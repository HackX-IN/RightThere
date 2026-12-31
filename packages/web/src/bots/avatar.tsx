import type { CSSProperties, ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { usePreference } from "../lib/preferences.ts";
import { cn } from "../lib/utils.ts";
import { type Art, drawArt, drawnArt, readArt } from "./art.ts";
import "./blink.ts";

/** A bot's own colour, and a deeper shade of it that carries white text at 4.5 to 1 or better. */
const SHADES = {
  "#19c2a5": "#0a7f6d",
  "#3d8bff": "#1d68e3",
  "#8f6bff": "#7046ea",
  "#d05cf0": "#a430c6",
  "#ff5f9e": "#cc2a72",
  "#ff6057": "#cf3029",
  "#ff8534": "#b8500c",
  "#f7bb32": "#8f6200",
  "#55c75c": "#2a7d33",
  "#8296ae": "#51667f",
} as const;
type Color = keyof typeof SHADES;
export const COLORS = Object.keys(SHADES) as [Color, ...Color[]];

/** The owner's messages to a bot, and the send button, wear that bot's colour. */
export const chatColors = ({ color }: Look) =>
  ({ "--bot-hue": color, "--bot-button": SHADES[color] }) as CSSProperties;

/** What the eyes, paws and body are doing. The movements are in peeker.css. */
export type Mood = "idle" | "thinking" | "writing" | "sad" | "asleep" | "listening" | "speaking";

const INK = "#13211e";
const BODY = "var(--peek)";
const LIGHT = "color-mix(in srgb, var(--peek) 72%, white)";
const DARK = "color-mix(in srgb, var(--peek) 62%, black)";

/** What tells one Peeker from another. Drawn behind the head on a 64 by 64 canvas. */
const TOPS = {
  bear: (
    <>
      <circle cx="18" cy="21" r="8" fill={BODY} />
      <circle cx="46" cy="21" r="8" fill={BODY} />
      <circle cx="18" cy="21" r="3.8" fill={LIGHT} />
      <circle cx="46" cy="21" r="3.8" fill={LIGHT} />
    </>
  ),
  cat: (
    <>
      <path d="M14 34 13 9q0-2 2-1l15 10z" fill={BODY} />
      <path d="m50 34 1-25q0-2-2-1L34 18z" fill={BODY} />
      <path d="m17 24-.5-9 7 5z" fill={LIGHT} />
      <path d="m47 24 .5-9-7 5z" fill={LIGHT} />
    </>
  ),
  bunny: (
    <>
      <rect x="18" y="6" width="10" height="26" rx="5" fill={BODY} transform="rotate(-7 23 28)" />
      <rect x="36" y="6" width="10" height="26" rx="5" fill={BODY} transform="rotate(7 41 28)" />
      <rect x="21" y="10" width="4" height="15" rx="2" fill={LIGHT} transform="rotate(-7 23 28)" />
      <rect x="39" y="10" width="4" height="15" rx="2" fill={LIGHT} transform="rotate(7 41 28)" />
    </>
  ),
  sprout: (
    <>
      <path d="M32 24V13" stroke={DARK} strokeWidth="3" strokeLinecap="round" />
      <path d="M32 14C22 15 18 10 18 4c9-1 14 3 14 10" fill="#7cc04b" />
      <path d="M32 14c0-7 4-10 12-10 0 7-4 11-12 10" fill="#5aa032" />
    </>
  ),
  spark: (
    <>
      <path d="M25 24 20 11M39 24l5-13" stroke={DARK} strokeWidth="3" strokeLinecap="round" />
      <circle cx="19.5" cy="9" r="4.5" fill="#ffc94d" />
      <circle cx="44.5" cy="9" r="4.5" fill="#ffc94d" />
    </>
  ),
  dragon: (
    <>
      <path d="M17 28q-7-9-3-17 3 8 12 11zM47 28q7-9 3-17-3 8-12 11z" fill="#f4e3c1" />
      <path d="m25 22 7-13 7 13z" fill={DARK} />
    </>
  ),
  chick: (
    <path
      d="M32 24c-2-6-6-7-8-6 1 3 3 5 5 6M32 24c-1-7 0-11 3-14 2 4 1 10-1 14M33 24c2-5 5-7 9-6-1 3-4 5-6 6"
      fill={DARK}
    />
  ),
  frog: (
    <>
      <circle cx="21" cy="25" r="10" fill={BODY} />
      <circle cx="43" cy="25" r="10" fill={BODY} />
    </>
  ),
  robot: (
    <>
      <path d="M32 22V11" stroke={DARK} strokeWidth="3" />
      <circle cx="32" cy="9" r="4.5" fill="#ff8a70" />
      <path d="M9 34h46v9H9z" fill={DARK} />
    </>
  ),
  fox: (
    <>
      <path d="M14 40 11 13q0-2 2-1l16 11z" fill={BODY} />
      <path d="m50 40 3-27q0-2-2-1L35 23z" fill={BODY} />
      <path d="M11.7 19 11 13q0-2 2-1l6 4.2zM52.3 19l.7-6q0-2-2-1l-6 4.2z" fill={INK} />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type Kind = keyof typeof TOPS;
export const KINDS = Object.keys(TOPS) as Kind[];

export interface Look {
  color: Color;
  kind: Kind;
  /** A drawn avatar in place of the Peeker. */
  art?: Art;
  /** Whose first letter stands in for the character, for owners who want none. */
  name?: string;
}

const seedOf = (text: string) =>
  [...text].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7);

const pick = <T,>(list: readonly T[], seed: number) => list[seed % list.length] as T;

/** Saved as `kind:color`, and `:style:seed` for a drawn one. Anything else, such as an old backup, gets a look from the bot's id. */
export function readLook(bot: { avatar: string; id: string; name: string }): Look {
  const { avatar, id, name } = bot;
  const [kind = "", color = "", style, drawing] = avatar.split(":");
  const seed = seedOf(id);
  const art = readArt(style, drawing);
  return {
    kind: KINDS.find((known) => known === kind) ?? pick(KINDS, seed),
    color: COLORS.find((known) => known === color) ?? pick(COLORS, seed >>> 4),
    ...(art && { art }),
    name,
  };
}

export const writeLook = ({ kind, color, art }: Look) =>
  [kind, color, ...(art ? [art.style, art.seed] : [])].join(":");

export function randomLook(): Look {
  return {
    kind: pick(KINDS, Math.floor(Math.random() * 1000)),
    color: pick(COLORS, Math.floor(Math.random() * 1000)),
  };
}

function Face({ kind }: { kind: Kind }) {
  // A frog's eyes sit on top of its head.
  const y = kind === "frog" ? 25 : 37;
  const [left, right] = kind === "frog" ? [21, 43] : [25, 39];
  return (
    <>
      {kind === "fox" ? <path d="M18 47q4-6 14-2 10-4 14 2v12H18z" fill="#fff6ea" /> : null}
      <g className="peeker-open">
        <ellipse cx={left} cy={y} rx="5.6" ry="6.4" fill="#fff" />
        <ellipse cx={right} cy={y} rx="5.6" ry="6.4" fill="#fff" />
        <g className="peeker-gaze">
          <g className="peeker-pupils">
            <circle cx={left} cy={y} r="3.4" fill={INK} />
            <circle cx={right} cy={y} r="3.4" fill={INK} />
            <circle cx={left + 1.2} cy={y - 1.3} r="1.1" fill="#fff" />
            <circle cx={right + 1.2} cy={y - 1.3} r="1.1" fill="#fff" />
          </g>
        </g>
      </g>
      <path
        className="peeker-shut"
        d={`M${left - 4} ${y}q4 4 8 0M${right - 4} ${y}q4 4 8 0`}
        fill="none"
        stroke={INK}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      {kind === "chick" ? (
        <path d="M28 43h8l-4 5z" fill="#ffb02e" />
      ) : (
        <path
          className="peeker-mouth"
          d="M29 45q3 2.6 6 0"
          fill="none"
          stroke={INK}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}
    </>
  );
}

/** Turns the eyes of a large Peeker to the pointer. */
function useGaze(on: boolean) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!on || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const look = (event: MouseEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = ref.current?.getBoundingClientRect();
        if (!box) return;
        const x = event.clientX - box.left - box.width / 2;
        const y = event.clientY - box.top - box.height / 2;
        const reach = 2 / Math.max(Math.hypot(x, y), 60);
        ref.current?.style.setProperty("--gaze-x", `${x * reach}px`);
        ref.current?.style.setProperty("--gaze-y", `${y * reach}px`);
      });
    };
    addEventListener("pointermove", look, { passive: true });
    // While something is dragged, the pointer is told about in this way only.
    addEventListener("dragover", look, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("pointermove", look);
      removeEventListener("dragover", look);
    };
  }, [on]);
  return ref;
}

interface AvatarProps {
  look: Look;
  size: number;
  mood?: Mood;
  className?: string;
}

export function BotAvatar(props: AvatarProps) {
  if (usePreference("avatars") === "plain") return <Monogram {...props} />;
  return props.look.art ? <Drawn {...props} art={props.look.art} /> : <Peeker {...props} />;
}

const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export const initialOf = (name = "") =>
  [...letters.segment(name.trim())][0]?.segment.toLocaleUpperCase() ?? "";

/** The first letter on the bot's colour. An svg, because notifications make a picture of it. */
function Monogram({ look, size, mood = "idle", className }: AvatarProps) {
  const initial = initialOf(look.name);
  return (
    <span
      aria-hidden="true"
      data-mood={mood}
      className={cn("drawn-avatar", className)}
      style={{ width: size, height: size, backgroundColor: SHADES[look.color] }}
    >
      <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
        <circle cx="16" cy="16" r="16" fill={SHADES[look.color]} />
        {initial ? (
          <text
            x="16"
            y="16.5"
            textAnchor="middle"
            dominantBaseline="central"
            fill="#fff"
            fontSize="15"
            fontWeight="600"
            fontFamily="system-ui, sans-serif"
          >
            {initial}
          </text>
        ) : (
          <circle cx="16" cy="16" r="5" fill="none" stroke="#fff" strokeWidth="2.5" />
        )}
      </svg>
    </span>
  );
}

function Drawn({ art, look, size, mood = "idle", className }: AvatarProps & { art: Art }) {
  const { style, seed } = art;
  const [, setReady] = useState("");
  const src = drawnArt(art);
  useEffect(() => {
    let isGone = false;
    if (!drawnArt({ style, seed })) {
      drawArt({ style, seed }).then(
        (uri) => isGone || setReady(uri),
        () => {},
      );
    }
    return () => {
      isGone = true;
    };
  }, [style, seed]);
  return (
    <span
      aria-hidden="true"
      data-mood={mood}
      className={cn("drawn-avatar", className)}
      style={{
        width: size,
        height: size,
        backgroundColor: `color-mix(in srgb, ${look.color} 32%, white)`,
      }}
    >
      {src ? <img src={src} alt="" draggable={false} /> : null}
    </span>
  );
}

/** A Peeker: RightThere's own bot characters, who look up over an edge with their paws on it. */
function Peeker({ look, size, mood = "idle", className }: AvatarProps) {
  const ref = useGaze(size >= 64);
  const shade = useId();
  const [shown, setShown] = useState(mood);
  const [finished, setFinished] = useState(false);
  if (shown !== mood) {
    setShown(mood);
    setFinished(mood === "idle" && (shown === "thinking" || shown === "writing"));
  }
  const style = {
    width: size,
    height: size,
    "--peek": look.color,
  } as CSSProperties;
  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-mood={mood}
      data-finished={finished || undefined}
      className={cn("peeker", className)}
      style={style}
    >
      <svg viewBox="1 -4 62 62" aria-hidden="true">
        <defs>
          <linearGradient id={shade} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "color-mix(in oklab, var(--peek) 82%, white)" }} />
            <stop offset="0.45" style={{ stopColor: "var(--peek)" }} />
            <stop offset="1" style={{ stopColor: "color-mix(in oklab, var(--peek) 80%, black)" }} />
          </linearGradient>
        </defs>
        {/* An inner svg cuts off what is below the edge, so a Peeker can duck behind it. */}
        <svg x="-20" y="-30" width="104" height="87" viewBox="-20 -30 104 87" aria-hidden="true">
          <g transform="translate(32 57) scale(1.18) translate(-32 -57)">
            <g className="peeker-body">
              <g className="peeker-top">{TOPS[look.kind]}</g>
              <rect
                x={look.kind === "robot" ? 12 : 14}
                y="21"
                width={look.kind === "robot" ? 40 : 36}
                height="54"
                rx={look.kind === "robot" ? 9 : 18}
                fill={`url(#${shade})`}
              />
              <Face kind={look.kind} />
            </g>
          </g>
        </svg>
        <g fill={LIGHT}>
          <rect className="peeker-paw" x="13" y="50" width="12" height="9" rx="4.5" />
          <rect className="peeker-paw" x="39" y="50" width="12" height="9" rx="4.5" />
        </g>
      </svg>
    </span>
  );
}

const SLOTS: Record<number, { scale: number; places: string[] }> = {
  2: { scale: 0.68, places: ["top-0 left-0", "right-0 bottom-0"] },
  3: {
    scale: 0.56,
    places: ["top-0 left-1/2 -translate-x-1/2", "bottom-0 left-0", "right-0 bottom-0"],
  },
};

export function GroupAvatar({
  members,
  size,
  mood = "idle",
}: {
  members: Look[];
  size: number;
  mood?: Mood;
}) {
  const shown = members.slice(0, 3);
  const [first] = shown;
  const box = { width: size, height: size };
  if (!first) return <span className="block flex-none rounded-full bg-muted" style={box} />;
  const layout = SLOTS[shown.length];
  if (!layout) return <BotAvatar look={first} size={size} mood={mood} />;
  return (
    <span aria-hidden="true" className="relative block flex-none" style={box}>
      {shown.map((look, index) => (
        <span key={layout.places[index]} className={cn("absolute flex", layout.places[index])}>
          <BotAvatar look={look} size={Math.round(size * layout.scale)} mood={mood} />
        </span>
      ))}
    </span>
  );
}
