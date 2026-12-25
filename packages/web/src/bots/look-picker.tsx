// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { Dices } from "lucide-react";
import { useState } from "react";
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
  return (
    <div className="space-y-4">
      <fieldset className="flex flex-wrap gap-1.5">
        <legend className="sr-only">Style</legend>
        {[{ id: null, name: "Peekers" }, ...ART_STYLES].map(({ id, name }) => (
          <button
            key={name}
            type="button"
            aria-pressed={style === id}
            onClick={() => setStyle(id)}
            className="h-7 rounded-full bg-ink/[0.05] px-2.5 text-body-sm text-ink-secondary outline-none hover:bg-ink/[0.08] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus aria-pressed:bg-ink aria-pressed:text-app"
          >
            {name}
          </button>
        ))}
      </fieldset>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings form styling along. */}
      <div
        role="group"
        aria-label="Character"
        className="grid grid-cols-5 justify-items-center gap-3"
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
                <BotAvatar look={{ ...plain, art: { style, seed } }} size={44} />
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
                <BotAvatar look={{ ...plain, kind }} size={44} />
              </button>
            ))}
      </div>
      {style ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="mx-auto flex"
          onClick={() => setSeeds(newSeeds(value.art?.seed))}
        >
          <Dices />
          Show others
        </Button>
      ) : null}
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings form styling along. */}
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
            className={`size-[22px] ${ring}`}
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
    </div>
  );
}

const newSeeds = (kept?: string) => [
  ...(kept ? [kept] : []),
  ...Array.from({ length: kept ? 9 : 10 }, randomSeed),
];
