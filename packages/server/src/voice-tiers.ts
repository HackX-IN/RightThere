import { z } from "zod";
import { composioActions } from "./app-catalog.ts";
import { day } from "./plain-words.ts";
import { onlyLooks } from "./toolbox.ts";
import { speakable } from "./voices.ts";

/**
 * Which actions the owner may approve by voice, and what they have to say for it (decision 79). Code
 * settles both from the action itself. Whatever it does not know, or cannot say aloud in full, needs a
 * click.
 */
export const TIERS = ["low", "medium", "high", "pay"] as const;
export type Tier = (typeof TIERS)[number];
export const voiceLimit = z.enum(["off", ...TIERS]);
/** The riskiest tier that the owner approves by voice. */
export type VoiceLimit = z.infer<typeof voiceLimit>;

export const within = (tier: Tier, limit: VoiceLimit) =>
  limit !== "off" && TIERS.indexOf(tier) <= TIERS.indexOf(limit);

export interface Asked {
  source: { name: string; kind: string; target: string };
  tool: string;
  changes: boolean;
  input: Record<string, unknown>;
  /** The owner's usual account of each app. */
  accounts: Record<string, string>;
}

export interface Spoken {
  tier: Tier;
  /** What is read aloud: all that the action was given. */
  say: string;
  /** What the owner may say, best first. */
  answers: string[];
}

const words = (text: string) => new Set(text.split(" "));
const PAYS = words(
  "pay pays payment payments payout purchase buy order orders checkout charge transfer refund book booking subscribe subscription donate invest trade withdraw money funds",
);
const HARMS = words(
  "delete remove trash destroy purge clear drop erase archive cancel discard revoke leave reset wipe unsubscribe publish post share deploy release push merge tweet grant upload public permission permissions access member members collaborator collaborators invite",
);
const SENDS = words("send reply respond forward message email comment notify");
const CREATES = words("create add schedule draft");
const CHANGES = words("update edit change rename label mark star");
/** Reading words that a tool may carry in its name although it opens something up or costs money. */
const OPENS = /public|visib|shar|permission|role|access/i;
const CLOSED = new Set(["private", "false", "none", "default", "no"]);

const LOOK_ANSWERS = ["yes", "go ahead"];
const SEND_ANSWERS = ["send it", "भेज दो"];
const CREATE_ANSWERS = ["create it", "बना दो"];
const CHANGE_ANSWERS = ["change it", "बदल दो"];
const ALLOW_ANSWERS = ["allow it", "अनुमति है"];

const MAX_SAID = 600;
const ADDRESS = /https?:|www\./i;
/** Signs nobody can see or hear. Two of them belong to Indian scripts and emoji. */
const UNSEEN = /(?![\u200c\u200d])[\p{Cf}\p{Co}\p{Zl}\p{Zp}]|(?![\n\r\t])\p{Cc}/u;
/** A made-up name such as 18fa3c9be2d1: read aloud it tells the owner nothing. */
const isCode = (key: string, text: string) =>
  (/(^|_)ids?$/.test(key) && /\d/.test(text)) ||
  /(?=[^\s]*\d)(?=[^\s]*[a-z])\b[\w-]{16,}\b/i.test(text.replace(/\S+@\S+/g, ""));

class Unsayable extends Error {}

const snake = (name: string) =>
  name
    .replace(/([a-z\d])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_");

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** One value in words, whole or not at all. */
function sayValue(key: string, value: unknown): string {
  if (Array.isArray(value)) return value.map((one) => sayValue(key, one)).join(", ");
  if (typeof value === "object" && value !== null) return sayAll(value as Record<string, unknown>);
  if (key === "days" && typeof value === "number") return DAYS[value] ?? String(value);
  if (typeof value === "boolean") return value ? "yes" : "no";
  const text = String(value);
  if (UNSEEN.test(text) || ADDRESS.test(text) || isCode(key, text)) throw new Unsayable();
  return day(text) ?? speakable(text);
}

const isEmpty = (value: unknown) =>
  value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length);

const sayAll = (input: Record<string, unknown>): string =>
  Object.entries(input)
    .filter(([, value]) => !isEmpty(value))
    .map(([name, value]) => {
      const key = snake(name);
      return `${key.replaceAll("_", " ")}: ${sayValue(key, value)}`;
    })
    .join(". ");

function opensUp(value: unknown, key = ""): boolean {
  if (Array.isArray(value)) return value.some((one) => opensUp(one, key));
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).some(([name, inner]) => opensUp(inner, name));
  }
  return OPENS.test(key) && !isEmpty(value) && !CLOSED.has(String(value).toLowerCase());
}

/** Undefined when only a click will do. */
export function spokenAction({
  source,
  tool,
  changes,
  input,
  accounts,
}: Asked): Spoken | undefined {
  let app = source.name;
  let name = tool;
  let given = input;
  let looks = !changes && onlyLooks({ source: app, tool });
  const { target } = source;
  if (source.kind === "builtin") {
    const program = typeof input.program === "string" ? input.program : "";
    if (target === "screen") {
      if (tool !== "use_window" || UNSEEN.test(`${program}${input.title}`)) return;
      const say = `See and use this window, with the mouse and the keyboard: ${speakable(`${input.title}`)}, in ${speakable(program)}`;
      return finished("medium", say, ALLOW_ANSWERS);
    }
    if (target === "apps") {
      if (tool === "open" && program && !UNSEEN.test(program)) {
        return finished("low", `Open ${speakable(program)}`, LOOK_ANSWERS);
      }
      const say = { windows: "See which programs are open", read: "Read a program's window" }[tool];
      return say ? finished("low", say, LOOK_ANSWERS) : undefined;
    }
    // A press may do anything, and code cannot be read aloud.
    if (target !== "schedules" || !["add", "remove"].includes(tool)) return;
    // Its id was checked against its title, which is said.
    if (tool === "remove") given = { title: input.title };
    name = `${tool}_schedule`;
    app = "RightThere";
  }
  const actions = composioActions(tool, input);
  if (actions) {
    const [action, another] = actions;
    const [entry] = input.tools as { account?: unknown }[];
    if (!action || another) return;
    // The owner has to hear of an account that is not their usual one, and its name is a code.
    if (entry?.account !== undefined && entry.account !== accounts[action.app]) return;
    ({ app, name, input: given } = action);
    looks = action.reads;
  } else if (/^COMPOSIO_/.test(tool)) return;

  const place = snake(app);
  name = snake(name);
  while (name.startsWith(`${place}_`)) name = name.slice(place.length + 1);
  const parts = name.split("_").filter(Boolean);
  const [verb = ""] = parts;
  const what = parts.join(" ");
  const line = `${what} in ${app.replaceAll("_", " ")}`;
  if (looks) return finished("low", line, LOOK_ANSWERS);
  try {
    const say = [line, sayAll(given)].filter(Boolean).join(". ");
    const pays = parts.some((part) => PAYS.has(part));
    if (pays || opensUp(given) || parts.some((part) => HARMS.has(part))) {
      const phrase = phraseFor(parts, given);
      return phrase ? finished(pays ? "pay" : "high", say, [phrase]) : undefined;
    }
    if (SENDS.has(verb)) return finished("medium", say, SEND_ANSWERS);
    if (CREATES.has(verb)) return finished("medium", say, CREATE_ANSWERS);
    if (CHANGES.has(verb)) return finished("medium", say, CHANGE_ANSWERS);
  } catch (error) {
    if (!(error instanceof Unsayable)) throw error;
  }
  return;
}

function finished(tier: Tier, line: string, answers: string[]): Spoken | undefined {
  const say = `${line.replace(/^\p{L}/u, (letter) => letter.toUpperCase()).replace(/[.\s]+$/, "")}.`;
  // What is too long to listen to is approved by reading it.
  return say.length > MAX_SAID ? undefined : { tier, say, answers };
}

/** "Delete this event", or "delete these 3 files". It names the action, so no other one fits it. */
function phraseFor([verb, ...things]: string[], input: Record<string, unknown>) {
  if (!verb || things.length === 0) return;
  const thing = things.join(" ");
  const lists = Object.values(input).filter((value) => Array.isArray(value));
  const count = lists.length === 1 ? (lists[0]?.length ?? 0) : 0;
  return count > 1 ? `${verb} these ${count} ${thing}` : `${verb} this ${thing}`;
}

export type Heard = "yes" | "no" | "again" | "other";

const NOS = words("no nope don't dont not never cancel stop नहीं नही मत ना रद्द रुको cannot can't");
const NUMBERS = "one two three four five six seven eight nine ten".split(" ");
/** Politeness and pointing, which change nothing. */
const FILLERS = words("yes please okay ok now this these the that just so हाँ हां जी प्लीज़ प्लीज इसे");
const YESES = new Set([
  ...["yes", "yes please", "yeah", "yep", "yup", "ok", "okay", "sure", "go ahead", "yes go ahead"],
  ...["approve", "approve it", "yes approve", "yes approve it", "approved", "allow", "allow it"],
  ...["yes yes", "do it", "yes do it", "okay go ahead", "ok go ahead", "please go ahead"],
  ...["हाँ", "हां", "जी हाँ", "जी हां", "ठीक है", "हाँ ठीक है", "कर दो", "हाँ कर दो", "हां कर दो", "आगे बढ़ो"],
]);
const APPROVES = ["approve", "approve it"];
const SAME: Record<string, string[]> = {
  "send it": ["send", ...APPROVES, "भेज दो", "भेजो", "भेज दीजिए"],
  "create it": ["create", ...APPROVES, "add it", "बना दो", "बनाओ", "जोड़ दो"],
  "change it": ["change", ...APPROVES, "update it", "बदल दो", "बदलो"],
  "allow it": ["allow", ...APPROVES, "अनुमति है", "अनुमति दो"],
};

const wordsOf = (text: string) =>
  (
    text
      .normalize("NFC")
      .toLowerCase()
      .replaceAll("’", "'")
      .match(/[\p{L}\p{M}\p{N}']+/gu) ?? []
  ).map((word) => String(NUMBERS.indexOf(word) + 1 || word));
const plain = (text: string) => wordsOf(text).join(" ");
/** The words that carry meaning. "Files" and "file" sound almost the same. */
const core = (text: string) =>
  wordsOf(text)
    .filter((word) => !FILLERS.has(word))
    .map((word) => (word.length > 3 ? word.replace(/s$/, "") : word))
    .join(" ");

/**
 * What an answer means for one action. The whole answer has to be the right words: "yes, but change
 * the time" is no approval. Anything that sounds like a no is one.
 */
export function answered(text: string, { tier, answers }: Spoken): Heard {
  const said = wordsOf(text);
  if (said.length === 0) return "again";
  const [best = ""] = answers;
  // "Cancel this event" asks for it. "Cancel" alone does not.
  if (tier === "high" || tier === "pay") {
    if (core(text) === core(best)) return "yes";
  } else if (tier === "medium") {
    if ([best, ...(SAME[best] ?? [])].some((one) => core(text) === core(one))) return "yes";
  } else if ([...YESES].some((one) => plain(one) === plain(text))) return "yes";
  if (said.length <= 4 && said.some((word) => NOS.has(word))) return "no";
  const [verb = ""] = wordsOf(best);
  return said.length <= 4 || ((tier === "high" || tier === "pay") && said.includes(verb))
    ? "again"
    : "other";
}
