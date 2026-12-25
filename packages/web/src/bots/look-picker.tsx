// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { BotAvatar, COLORS, KINDS, type Look } from "./avatar.tsx";

export function LookPicker({ value, onChange }: { value: Look; onChange: (look: Look) => void }) {
  const ring =
    "rounded-full outline-none ring-offset-2 ring-offset-popover transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-foreground";
  return (
    <div className="space-y-4">
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings form styling along. */}
      <div
        role="group"
        aria-label="Character"
        className="grid grid-cols-5 justify-items-center gap-3"
      >
        {KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            aria-label={kind}
            aria-pressed={kind === value.kind}
            onClick={() => onChange({ ...value, kind })}
            className={ring}
          >
            <BotAvatar look={{ ...value, kind }} size={44} />
          </button>
        ))}
      </div>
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
