import { openZip, type Zip, ZipError } from "./zip.ts";

/**
 * The words of text, Word and Excel files. What comes out is as untrusted as the file: whoever
 * hands it to a model wraps it with outside().
 */
export const TEXT_TYPE = "text/plain";
export const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const DOCUMENT_TYPES = [TEXT_TYPE, DOCX_TYPE, XLSX_TYPE] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const isDocument = (type: string): type is DocumentType =>
  (DOCUMENT_TYPES as readonly string[]).includes(type);

/** The message is for the owner. */
export class FileError extends Error {
  override name = "FileError";
}

export const KINDS = "text files, Word (.docx) and Excel (.xlsx)";
const MAX_SHEETS = 30;
const MAX_COLUMNS = 200;

export interface Extracted {
  type: DocumentType;
  text: string;
  /** The file holds more than `limit` characters. */
  cut: boolean;
}

/** Decided by what is in the file. Its name is only used to talk about it. */
export function extract(data: Uint8Array, name: string, limit: number): Extracted {
  const refuse = (why: string) => new FileError(`${name} ${why}`);
  const start = Buffer.from(data.subarray(0, 8)).toString("latin1");
  if (start.startsWith("\xd0\xcf\x11\xe0")) {
    throw refuse("is an old Office file or has a password. Save it as .docx or .xlsx without one.");
  }
  let type: DocumentType = TEXT_TYPE;
  let text: string | undefined;
  if (start.startsWith("PK\x03\x04")) {
    try {
      const zip = openZip(data);
      if (zip.names.includes("word/document.xml")) {
        type = DOCX_TYPE;
        text = docx(zip, limit);
      } else if (zip.names.includes("xl/workbook.xml")) {
        type = XLSX_TYPE;
        text = xlsx(zip, limit);
      }
    } catch (error) {
      if (!(error instanceof ZipError)) throw error;
      if (error.message === "too large") throw refuse("unpacks to too much to be read.");
      throw refuse(
        error.message === "locked" ? "has a password." : "is damaged and cannot be read.",
      );
    }
  } else text = plain(data);
  if (text === undefined) throw refuse(`cannot be read. Only ${KINDS} can be.`);
  text = text.trim();
  if (!text) throw refuse("has no text in it.");
  return { type, text: clip(text, limit), cut: text.length > limit };
}

/** Without cutting through the middle of a sign. */
export const clip = (text: string, limit: number) =>
  text.length > limit ? text.slice(0, limit).replace(/\p{Cs}$/u, "") : text;

/** Nothing for what is not text. */
function plain(data: Uint8Array): string | undefined {
  const [first, second] = data;
  if (first === 0xff && second === 0xfe) return new TextDecoder("utf-16le").decode(data);
  if (first === 0xfe && second === 0xff) return new TextDecoder("utf-16be").decode(data);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    // Excel on Windows still writes CSV in the old code page.
    text = new TextDecoder("windows-1252").decode(data);
  }
  // Signs that text does not have, but programs, pictures and archives do.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: that is what is looked for.
  return /[\x00-\x08\x0e-\x1a\x1c-\x1f]/.test(text) ? undefined : text;
}

/**
 * Goes through the tags of an XML file once. A split, not a parser or a pattern over the whole
 * text, so that a hostile file cannot make it slow. `text` follows the tag.
 */
function* tags(xml: Buffer | undefined) {
  for (const part of xml?.toString("utf8").split("<") ?? []) {
    const end = part.indexOf(">");
    if (end < 0) continue;
    const inside = part.slice(0, end);
    const closing = inside.startsWith("/");
    const space = inside.search(/[\s/]/);
    const name = closing ? inside.slice(1).trim() : space < 0 ? inside : inside.slice(0, space);
    yield {
      // Most files write "w:t" or "t", some "x:t".
      name: name.slice(name.indexOf(":") + 1),
      closing,
      empty: inside.endsWith("/"),
      inside,
      text: part.slice(end + 1),
    };
  }
}

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

const decode = (text: string) =>
  text.replace(/&(#x?[0-9a-fA-F]{1,6}|lt|gt|amp|quot|apos);/g, (whole, entity: string) => {
    if (!entity.startsWith("#")) return NAMED[entity] ?? whole;
    const code = Number(entity[1] === "x" ? `0x${entity.slice(2)}` : entity.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

const attribute = (inside: string, name: string) =>
  decode(new RegExp(`\\s${name}="([^"]*)"`).exec(inside)?.[1] ?? "");

function docx(zip: Zip, limit: number): string {
  let out = "";
  for (const { name, closing, inside, text } of tags(zip.read("word/document.xml"))) {
    if (name === "t" && !closing) out += decode(text);
    else if (name === "tab" && !closing && !inside.includes("w:val")) out += "\t";
    else if (name === "br" || name === "cr") out += "\n";
    else if (name === "p" && closing) out += "\n";
    else if (name === "tc" && closing) out = `${out.replace(/\n$/, "")}\t`;
    else if (name === "tr" && closing) out += "\n";
    if (out.length > limit + 1000) break;
  }
  return out;
}

/** The text of every `si` of the shared strings, without the hints for how to say it. */
function sharedStrings(zip: Zip): string[] {
  const all: string[] = [];
  let one = "";
  let hint = false;
  for (const { name, closing, empty, text } of tags(zip.read("xl/sharedStrings.xml"))) {
    if (name === "rPh" && !empty) hint = !closing;
    else if (name === "t" && !closing && !hint) one += decode(text);
    else if (name === "si" && (closing || empty)) {
      all.push(one);
      one = "";
    }
  }
  return all;
}

/** "C7" is the third column. */
function column(ref: string): number {
  let at = 0;
  for (const letter of /^[A-Z]{1,3}/.exec(ref)?.[0] ?? "") at = at * 26 + letter.charCodeAt(0) - 64;
  return at - 1;
}

function sheets(zip: Zip): { name: string; path: string }[] {
  const targets = new Map<string, string>();
  for (const { name, inside } of tags(zip.read("xl/_rels/workbook.xml.rels"))) {
    if (name !== "Relationship") continue;
    const target = attribute(inside, "Target");
    targets.set(attribute(inside, "Id"), target.startsWith("/") ? target.slice(1) : `xl/${target}`);
  }
  const found: { name: string; path: string }[] = [];
  for (const { name, closing, inside } of tags(zip.read("xl/workbook.xml"))) {
    if (name !== "sheet" || closing) continue;
    const path = targets.get(attribute(inside, "r:id"));
    if (path) found.push({ name: attribute(inside, "name"), path });
  }
  return found;
}

/** Each sheet as rows with tabs between the cells. Dates stay the numbers that Excel stores. */
function xlsx(zip: Zip, limit: number): string {
  const shared = sharedStrings(zip);
  let out = "";
  for (const sheet of sheets(zip).slice(0, MAX_SHEETS)) {
    let body = "";
    let row: string[] = [];
    let type = "";
    let at = 0;
    let value = "";
    let held = out.length + body.length;
    for (const { name, closing, empty, inside, text } of tags(zip.read(sheet.path))) {
      if (name === "c" && !closing) {
        type = attribute(inside, "t");
        const ref = attribute(inside, "r");
        at = ref ? column(ref) : row.length;
        value = "";
      }
      if ((name === "v" || name === "t") && !closing && !empty) value += decode(text);
      if (name === "c" && (closing || empty) && value && at >= 0 && at < MAX_COLUMNS) {
        // One long shared text named by many cells would otherwise fill the memory.
        const cell = (type === "s" ? (shared[Number(value)] ?? "") : value).slice(0, limit - held);
        row[at] = cell;
        held += cell.length;
      }
      if (name === "row" && closing) {
        if (row.length) body += `${Array.from(row, (cell) => cell ?? "").join("\t")}\n`;
        row = [];
        held = out.length + body.length;
        if (held > limit) break;
      }
    }
    if (body) out += `## ${sheet.name}\n${body}\n`;
    if (out.length > limit) break;
  }
  return out;
}
