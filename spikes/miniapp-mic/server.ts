// Tests a phone's microphone inside Telegram. Needs an HTTPS address that forwards to this PC.
import { createApp } from "./app.ts";

const PORT = 8787;
const botToken = process.env.TELEGRAM_BOT_TOKEN ?? "";
const allowedUserId = Number(process.env.TELEGRAM_ALLOWED_USER_ID);
const publicUrl = URL.parse(process.env.MINIAPP_PUBLIC_URL ?? "");

if (!botToken || !Number.isSafeInteger(allowedUserId) || allowedUserId <= 0) {
  fail("Fill in TELEGRAM_BOT_TOKEN and TELEGRAM_ALLOWED_USER_ID in .env.");
}
if (publicUrl?.protocol !== "https:") {
  fail(`Fill in MINIAPP_PUBLIC_URL in .env: an https:// address that forwards to port ${PORT}.`);
}

const server = createApp({
  botToken,
  allowedUserId,
  origin: publicUrl.origin,
  report: (line) => console.log(line),
});
server.listen(PORT, "127.0.0.1", async () => {
  console.log(`Listening on 127.0.0.1:${PORT}.`);
  // The address holds the bot token, so failures print Telegram's reason and never the request.
  const reply = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: allowedUserId,
      text: "RightThere microphone test",
      reply_markup: {
        inline_keyboard: [[{ text: "Open test", web_app: { url: `${publicUrl.origin}/` } }]],
      },
    }),
    signal: AbortSignal.timeout(15_000),
  })
    .then((response) => response.json() as Promise<{ ok?: boolean; description?: string }>)
    .catch(() => ({ ok: false, description: "Telegram could not be reached." }));
  console.log(
    reply.ok
      ? "Sent you a Telegram message. Open it on your phone and tap Open test."
      : `Telegram refused: ${reply.description}. Send /start to your bot first.`,
  );
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
