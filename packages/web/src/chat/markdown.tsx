import {
  Check,
  Image,
  Info,
  Lightbulb,
  type LucideIcon,
  MessageSquareWarning,
  OctagonAlert,
  TriangleAlert,
} from "lucide-react";
import { createContext, memo, type ReactNode, useContext, useId, useMemo } from "react";
import ReactMarkdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ChartCard } from "./chart-card.tsx";
import { CodeCard } from "./code-card.tsx";
import { ConnectCard, offeredApp } from "./connect-card.tsx";
import {
  isOutside,
  LinkQuestions,
  OutsideLink,
  placeOf,
  useLinkQuestion,
} from "./outside-link.tsx";
import { type Callout, rehypeRich, splitBlocks, textOf } from "./rich.ts";
import { TableCard } from "./table-card.tsx";

/** Whether the code at the end of this part is still being written. */
const Unfinished = createContext(false);

const CALLOUT: Record<Callout, { icon: LucideIcon; label: string }> = {
  note: { icon: Info, label: "Note" },
  tip: { icon: Lightbulb, label: "Tip" },
  important: { icon: MessageSquareWarning, label: "Important" },
  warning: { icon: TriangleAlert, label: "Warning" },
  caution: { icon: OctagonAlert, label: "Caution" },
};

/** Kept outside the component: new ones on every draw would throw away what is open or copied. */
const COMPONENTS: Components = {
  a: function Anchor({ href = "", children, id, "aria-label": label }) {
    if (isOutside(href)) return <OutsideLink href={href}>{children}</OutsideLink>;
    const app = offeredApp(href);
    if (app) return <ConnectCard app={app} />;
    // From a note to its place and back, inside the same message.
    if (!href.startsWith("#")) return <span>{children}</span>;
    return (
      <a
        id={id}
        href={href}
        aria-label={label}
        className="note-link"
        onClick={(event) => {
          event.preventDefault();
          const target = document.getElementById(decodeURIComponent(href.slice(1)));
          target?.scrollIntoView({ block: "nearest" });
          (target?.matches("a") ? target : target?.querySelector("a"))?.focus();
        }}
      >
        {children}
      </a>
    );
  },
  blockquote: ({ node, children }) => {
    const kind = node?.properties.dataCallout as Callout | undefined;
    if (!kind) return <blockquote>{children}</blockquote>;
    const { icon: Icon, label } = CALLOUT[kind];
    return (
      <div role="note" aria-label={label} className="callout" data-callout={kind}>
        <p className="callout-title">
          <Icon aria-hidden="true" />
          {label}
        </p>
        {children}
      </div>
    );
  },
  img: function Picture({ src, alt }) {
    const ask = useLinkQuestion();
    const name = alt?.trim() || "Picture";
    if (typeof src !== "string" || !isOutside(src)) return <span>[Picture: {name}]</span>;
    // Loading a remote picture would already send its address out, so it only opens outside.
    return (
      <button
        type="button"
        className="picture-card"
        onClick={(event) => ask(src, event.currentTarget)}
      >
        <span className="picture-icon">
          <Image aria-hidden="true" size={19} strokeWidth={1.75} />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-body font-medium text-ink">{name}</span>
          <span className="block truncate text-label text-ink-secondary">
            Picture on {placeOf(src)}
          </span>
        </span>
      </button>
    );
  },
  input: ({ checked }) => (
    <span role="img" aria-label={checked ? "Done" : "Not done"} className="task-box">
      {checked ? <Check aria-hidden="true" strokeWidth={3} /> : null}
    </span>
  ),
  pre: function Pre({ node, children }) {
    const unfinished = useContext(Unfinished);
    const code = node?.children[0];
    if (code?.type !== "element") return <pre>{children}</pre>;
    const [name] = [code.properties.className].flat();
    const language = String(name ?? "").replace(/^language-/, "");
    const source = textOf(code).replace(/\n$/, "");
    return language.toLowerCase() === "chart" ? (
      <ChartCard source={source} unfinished={unfinished} />
    ) : (
      <CodeCard source={source} language={language} />
    );
  },
  table: ({ node, children }) => (
    <TableCard rows={Number(node?.properties.dataRows ?? 0)}>{children}</TableCard>
  ),
};

const REMARK: Options["remarkPlugins"] = [remarkGfm];
const REHYPE: Options["rehypePlugins"] = [() => rehypeRich()];

const Part = memo(function Part({
  text,
  unfinished,
  prefix,
}: {
  text: string;
  unfinished: boolean;
  prefix: string;
}): ReactNode {
  const naming = useMemo(() => ({ clobberPrefix: prefix }), [prefix]);
  return (
    <Unfinished value={unfinished}>
      <ReactMarkdown
        remarkPlugins={REMARK}
        rehypePlugins={REHYPE}
        remarkRehypeOptions={naming}
        components={COMPONENTS}
      >
        {text}
      </ReactMarkdown>
    </Unfinished>
  );
});

/**
 * `live` says that the text is still being written. Everything in it is untrusted: HTML stays text,
 * and nothing is loaded from outside.
 */
export const Markdown = memo(function Markdown({
  text,
  live = false,
}: {
  text: string;
  live?: boolean;
}) {
  const prefix = `${useId()}-`;
  const blocks = useMemo(() => splitBlocks(text), [text]);
  return (
    <LinkQuestions>
      <div className="markdown">
        {blocks.map((block, index) => (
          <Part
            // biome-ignore lint/suspicious/noArrayIndexKey: parts are only added at the end.
            key={index}
            text={block.text}
            unfinished={live && block.open}
            prefix={prefix}
          />
        ))}
      </div>
    </LinkQuestions>
  );
});
