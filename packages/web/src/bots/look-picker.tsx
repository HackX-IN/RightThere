// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { Check, Dices } from "lucide-react";
import { useState } from "react";
import { usePreference } from "../lib/preferences.ts";
import { Button } from "../ui/button.tsx";
import { ART_STYLES, type ArtStyle, randomSeed } from "./art.ts";
import { BotAvatar, COLORS, KINDS, type Look } from "./avatar.tsx";

export function LookPicker({ value, onChange }: { value: Look; onChange: (look: Look) => void }) {
  const ring =
    "rounded-full outline-none ring-offset-2 ring-offset-popover transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-foreground";
  const [style, setStyle] = useState<ArtStyle | null>(value.art?.style ?? null);
  // The chosen one stays in sight while the others change.
  const [seeds, setSeeds] = useState(() => newSeeds(value.art?.seed));
  const plain = { kind: value.kind, color: value.color };
  const face = (look: Look, size: number) => <BotAvatar look={look} size={size} />;
  const wear = (next: ArtStyle | null) => {
    if (next === style) return;
    setStyle(next);
    // The preview shows the style at once, without a second click.
    onChange(next ? { ...plain, art: { style: next, seed: seeds[0] as string } } : plain);
  };
  const surprise = () => {
    const pick = ART_STYLES[Math.floor(Math.random() * ART_STYLES.length)];
    if (!pick) return;
    const fresh = newSeeds();
    setSeeds(fresh);
    setStyle(pick.id);
    onChange({
      kind: value.kind,
      color: COLORS[Math.floor(Math.random() * COLORS.length)] as Look["color"],
      art: { style: pick.id, seed: fresh[0] as string },
    });
  };
  const tile =
    "press flex flex-col items-center gap-1 rounded-xl px-1 pt-2 pb-1.5 text-label text-ink-secondary outline-none hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus aria-pressed:bg-ink/[0.09] aria-pressed:font-medium aria-pressed:text-ink";
  const isPlain = usePreference("avatars") === "plain";
  const colours = (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset brings form styling along.
    <div
      role="group"
      aria-label="Colour"
      className="grid grid-cols-10 items-center justify-items-center"
    >
      {COLORS.map((color, index) => (
        <button
          key={color}
          type="button"
          aria-label={`Colour ${index + 1}`}
          aria-pressed={color === value.color}
          onClick={() => onChange({ ...value, color })}
          className={`grid size-6 place-items-center ${ring}`}
          style={{ backgroundColor: color }}
        >
          {color === value.color ? (
            <Check aria-hidden="true" className="size-3.5 text-white" strokeWidth={3} />
          ) : null}
        </button>
      ))}
    </div>
  );
  if (isPlain) {
    return (
      <div className="space-y-3">
        <p className="text-body-sm text-ink-secondary">
          Plain pictures are on. Choose Characters in Settings, General to pick a character.
        </p>
        {colours}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <fieldset className="grid grid-cols-5 gap-1">
        <legend className="sr-only">Style</legend>
        {[{ id: null, name: "Peekers" }, ...ART_STYLES].map(({ id, name }) => (
          <button
            key={name}
            type="button"
            aria-label={name}
            aria-pressed={style === id}
            onClick={() => wear(id)}
            className={tile}
          >
            {face(id ? { ...plain, art: { style: id, seed: SAMPLE } } : plain, 34)}
            <span className="max-w-full truncate">{name}</span>
          </button>
        ))}
        <button type="button" aria-label="Surprise me" onClick={surprise} className={tile}>
          <span className="grid size-[34px] place-items-center rounded-full bg-ink/[0.07]">
            <Dices aria-hidden="true" className="size-4" />
          </span>
          <span className="max-w-full truncate">Surprise</span>
        </button>
      </fieldset>
      <div className="space-y-2 rounded-2xl bg-ink/[0.04] p-3">
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings form styling along. */}
        <div
          role="group"
          aria-label="Character"
          className="grid grid-cols-5 justify-items-center gap-2.5"
        >
          {style
            ? seeds.map((seed, index) => (
                <button
                  key={seed}
                  type="button"
                  aria-label={`Avatar ${index + 1}`}
                  aria-pressed={value.art?.style === style && value.art.seed === seed}
                  onClick={() => onChange({ ...plain, art: { style, seed } })}
                  className={ring}
                >
                  {face({ ...plain, art: { style, seed } }, 48)}
                </button>
              ))
            : KINDS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  aria-label={kind}
                  aria-pressed={!value.art && kind === value.kind}
                  onClick={() => onChange({ ...plain, kind })}
                  className={ring}
                >
                  {face({ ...plain, kind }, 48)}
                </button>
              ))}
        </div>
        {style ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mx-auto flex"
            onClick={() => setSeeds(newSeeds(value.art?.seed))}
          >
            <Dices />
            Show others
          </Button>
        ) : null}
      </div>
      {colours}
    </div>
  );
}

/** One fixed face for each style tile, so the tiles do not change under the pointer. */
const SAMPLE = "rightthere";

const newSeeds = (kept?: string) => [
  ...(kept ? [kept] : []),
  ...Array.from({ length: kept ? 9 : 10 }, randomSeed),
];
