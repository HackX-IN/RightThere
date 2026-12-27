import { z } from "zod";

const CALL_MS = 20_000;
/** A timer cannot wait longer than 24 days, and starts at once when it should. */
const MAX_RETRY_SECONDS = 86_400;
const MAX_ANSWER_BYTES = 5_000_000;
/** How long Telegram keeps a request for new messages open. */
export const POLL_SECONDS = 50;

/** What Telegram refused or why it could not be reached. It never holds the token. */
export class TelegramError extends Error {
  readonly code: number;
  readonly retryAfterMs: number;
  constructor(code: number, message: string, retryAfterMs = 0) {
    super(message);
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

export type TelegramCall = (
  token: string,
  method: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<unknown>;

const answer = z.object({
  ok: z.boolean(),
  result: z.unknown().optional(),
  error_code: z.number().optional(),
  description: z.string().optional(),
  parameters: z.object({ retry_after: z.number().optional() }).optional(),
});

export type TelegramFile = (token: string, path: string, signal?: AbortSignal) => Promise<Buffer>;

/** https://core.telegram.org/bots/api#getfile */
export const fetchTelegramFile: TelegramFile = async (token, path, signal) => {
  const limits = [AbortSignal.timeout(CALL_MS), ...(signal ? [signal] : [])];
  try {
    const response = await fetch(`https://api.telegram.org/file/bot${token}/${path}`, {
      redirect: "error",
      signal: AbortSignal.any(limits),
    });
    // Asking again for a file that is gone or too large would hold up every later message.
    if (response.status === 404) throw new TelegramError(404, "Telegram no longer has this file.");
    if (Number(response.headers.get("content-length")) > MAX_ANSWER_BYTES) {
      throw new TelegramError(413, "This file is too large.");
    }
    if (!response.ok) throw new Error();
    return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    if (error instanceof TelegramError) throw error;
    throw new TelegramError(0, "Telegram could not be reached.");
  }
};

/** A file has to go as a form. Everything else goes as JSON. */
function encode(body: Record<string, unknown>): RequestInit {
  if (!Object.values(body).some((value) => value instanceof Blob)) {
    return { headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  }
  const form = new FormData();
  for (const [name, value] of Object.entries(body)) {
    if (value instanceof Blob) form.set(name, value, "voice.ogg");
    else form.set(name, String(value));
  }
  return { body: form };
}

/** https://core.telegram.org/bots/api#making-requests */
export const callTelegram: TelegramCall = async (token, method, body, signal) => {
  const wait = method === "getUpdates" ? POLL_SECONDS * 1000 + CALL_MS : CALL_MS;
  const limits = [AbortSignal.timeout(wait), ...(signal ? [signal] : [])];
  let text: string;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      ...encode(body),
      redirect: "error",
      signal: AbortSignal.any(limits),
    });
    if (Number(response.headers.get("content-length")) > MAX_ANSWER_BYTES) throw new Error();
    text = await response.text();
  } catch {
    // The original error may name the address, and the address holds the token.
    throw new TelegramError(0, "Telegram could not be reached.");
  }
  const parsed = answer.safeParse(parseJson(text));
  if (!parsed.success) throw new TelegramError(0, "Telegram sent an answer that makes no sense.");
  const { ok, result, error_code: code = 0, description = "", parameters } = parsed.data;
  if (ok) return result;
  const retry = Math.min(parameters?.retry_after ?? 0, MAX_RETRY_SECONDS) * 1000;
  throw new TelegramError(code, description.replaceAll(token, "").slice(0, 200), retry);
};

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const user = z.object({
  id: z.int(),
  first_name: z.string().default(""),
  username: z.string().optional(),
});
const chat = z.object({ id: z.int(), type: z.string() });

export const me = z.object({ username: z.string() });
export const webhook = z.object({ url: z.string().default("") });
export const sent = z.object({ message_id: z.int() });
export const found = z.object({ file_path: z.string().regex(/^[\w./-]+$/) });
/** Only the parts that are used. Everything else that Telegram sends is dropped here. */
export const update = z.object({
  update_id: z.int(),
  message: z
    .object({
      message_id: z.int(),
      from: user.optional(),
      chat,
      text: z.string().optional(),
      forward_origin: z.unknown().optional(),
      voice: z
        .object({ file_id: z.string(), duration: z.int(), file_size: z.int().optional() })
        .optional(),
    })
    .optional(),
  callback_query: z
    .object({
      id: z.string(),
      from: user,
      data: z.string().optional(),
      message: z.object({ message_id: z.int(), chat }).optional(),
    })
    .optional(),
});
export type Update = z.infer<typeof update>;
