import { Check, ChevronDown, Copy } from "lucide-react";
import { memo, useMemo, useState } from "react";
import { highlight, isDiff, languageName, type Token } from "../lib/highlight.ts";
import { Button } from "../ui/button.tsx";
import { Sideways } from "./sideways.tsx";
import { useCopy } from "./use-copy.ts";

/** Longer code is folded, unless hardly anything would be hidden. */
const SHOWN = 16;
const FOLDS_FROM = 24;

export const CodeCard = memo(function CodeCard({
  source,
  language = "",
  whole = false,
}: {
  source: string;
  language?: string;
  /** Never folded, where the code is all there is to see. */
  whole?: boolean;
}) {
  const [copied, copy] = useCopy();
  const [open, setOpen] = useState(false);
  const lines = useMemo(() => source.split("\n"), [source]);
  const folds = !whole && lines.length > FOLDS_FROM;
  const shown = folds && !open ? lines.slice(0, SHOWN).join("\n") : source;
  return (
    <div className="rich-card code-card" data-draft={language === "draft" || undefined}>
      <div className="rich-bar">
        <span className="truncate">{languageName(language)}</span>
        <CopyIcon
          copied={copied}
          label={language === "draft" ? "Copy text" : "Copy code"}
          onCopy={() => copy(source)}
        />
      </div>
      <Sideways label="Code">
        <pre>
          <code>
            {isDiff(language) ? (
              <DiffLines source={shown} />
            ) : (
              <Coloured {...{ shown, language }} />
            )}
          </code>
        </pre>
      </Sideways>
      {folds ? (
        <FoldButton open={open} onToggle={() => setOpen(!open)}>
          {`Show all ${lines.length} lines`}
        </FoldButton>
      ) : null}
    </div>
  );
});

export function CopyIcon({
  copied,
  label,
  onCopy,
}: {
  copied: boolean;
  label: string;
  onCopy: () => void;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={copied ? "Copied" : label}
      title={copied ? "Copied" : label}
      className="ms-auto text-ink-secondary hover:text-ink"
      onClick={onCopy}
    >
      {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
    </Button>
  );
}

export function FoldButton({
  open,
  onToggle,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  children: string;
}) {
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className="rich-fold">
      {open ? "Show less" : children}
      <ChevronDown aria-hidden="true" className={`size-3.5 ${open ? "rotate-180" : ""}`} />
    </button>
  );
}

function Coloured({ shown, language }: { shown: string; language: string }) {
  const tokens = useMemo(() => highlight(shown, language), [shown, language]);
  return tokens.map(({ kind, text }: Token, index) =>
    kind === "plain" ? (
      text
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of a text have no other name.
      <span key={index} className={`tok-${kind}`}>
        {text}
      </span>
    ),
  );
}

const DIFF_KINDS: [RegExp, string][] = [
  [/^(\+\+\+|---|diff |index )/, "file"],
  [/^@@/, "place"],
  [/^\+/, "added"],
  [/^-/, "removed"],
];

function DiffLines({ source }: { source: string }) {
  return source.split("\n").map((line, index) => (
    <span
      // biome-ignore lint/suspicious/noArrayIndexKey: the lines of a text have no other name.
      key={index}
      className="diff-line"
      data-diff={DIFF_KINDS.find(([start]) => start.test(line))?.[1]}
    >
      {`${line}\n`}
    </span>
  ));
}
