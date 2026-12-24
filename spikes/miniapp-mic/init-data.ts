import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_AGE_SECONDS = 300;
const CLOCK_SKEW_SECONDS = 30;

/**
 * Returns the Telegram user ID when Telegram signed this data for our bot recently, else undefined.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function verifyInitData(
  initData: string,
  botToken: string,
  now = Date.now() / 1000,
): number | undefined {
  const fields = new URLSearchParams(initData);
  const hash = fields.get("hash") ?? "";
  if (!botToken || !/^[0-9a-f]{64}$/.test(hash)) return undefined;
  if (new Set(fields.keys()).size !== fields.size) return undefined;

  if (!timingSafeEqual(Buffer.from(hash, "hex"), sign(fields, botToken))) return undefined;

  const age = now - Number(fields.get("auth_date") ?? Number.NaN);
  if (!(age >= -CLOCK_SKEW_SECONDS && age <= MAX_AGE_SECONDS)) return undefined;
  try {
    const id: unknown = JSON.parse(fields.get("user") ?? "")?.id;
    return typeof id === "number" && Number.isSafeInteger(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

/** Telegram's signature over every field except the hash. */
export function sign(fields: URLSearchParams, botToken: string): Buffer {
  const text = [...fields]
    .filter(([name]) => name !== "hash")
    .map(([name, value]) => `${name}=${value}`)
    .sort()
    .join("\n");
  const key = createHmac("sha256", "WebAppData").update(botToken).digest();
  return createHmac("sha256", key).update(text).digest();
}
