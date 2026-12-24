// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useRef, useState } from "react";
import { Input } from "../ui/input.tsx";

/** A name that turns into a text box when clicked. Enter or leaving saves, Escape does not. */
export function InlineName({
  value,
  maxLength,
  onSave,
}: {
  value: string;
  maxLength: number;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const text = "text-heading3 font-medium";
  if (draft === null) {
    return (
      <button
        type="button"
        aria-label={`Edit name, ${value}`}
        className={`min-w-0 max-w-full cursor-text rounded px-2 break-words outline-none focus-visible:ring-2 focus-visible:ring-ring ${text}`}
        onClick={() => {
          cancelled.current = false;
          setDraft(value);
        }}
      >
        {value}
      </button>
    );
  }
  return (
    <Input
      autoFocus
      aria-label="Name"
      value={draft}
      maxLength={maxLength}
      className={`h-auto border-transparent bg-transparent p-0 text-center shadow-none ${text}`}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const next = draft.trim();
        setDraft(null);
        if (!cancelled.current && next && next !== value) onSave(next);
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          event.preventDefault();
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
    />
  );
}
