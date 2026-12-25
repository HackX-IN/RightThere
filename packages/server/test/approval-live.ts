// Real Claude Code with the Haiku model and a made-up calculator: does a bot finish a task whose every
// step waits for approval, without doing a step twice? Uses the owner's plan.
// `node packages/server/test/approval-live.ts`
import { ClaudeCliEngine } from "../../llm/src/index.ts";
import { start } from "./helpers.ts";

const ref = { type: "object", properties: { name: { type: "string" } }, required: ["name"] };
const none = { type: "object", properties: {} };
async function trial(n: number) {
  let display = "0",
    typed = "";
  const pressed: string[] = [];
  const source = {
    list: async () => [
      {
        name: "read",
        description: "Reads the calculator window: its display and keys.",
        inputSchema: none,
        changes: false,
      },
      {
        name: "click",
        description: "Presses one key of the calculator: 0 to 9, x or =.",
        inputSchema: ref,
        changes: true,
      },
    ],
    call: async (tool: string, input: Record<string, string>) => {
      if (tool === "read") return { text: `Display: ${display}. Keys: 0 1 2 3 4 5 6 7 8 9 x =` };
      const key = String(input.name);
      pressed.push(key);
      if (key === "=")
        display = String(
          typed
            .split("x")
            .map(Number)
            .reduce((a, b) => a * b),
        );
      else {
        typed += key;
        display = typed;
      }
      return { text: "Done. Read the window to see what changed." };
    },
    close: async () => {},
  };
  const server = start(
    async function* () {},
    ":memory:",
    undefined,
    async () => source,
  );
  const real = new ClaudeCliEngine();
  server.engine.run = (request, signal?: AbortSignal) =>
    real.run({ ...request, model: "haiku" }, signal);
  const { api } = server;
  const botId = await server.addBot("Byte");
  const { id } = await api.tools.add({ name: "calc", kind: "mcp", target: "https://calc.example" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId, on: true });
  const { id: threadId } = await api.threads.create({ title: "Byte", botIds: [botId] });
  await api.messages.send({
    threadId,
    text: "Press 6, x, 7 and = in the calculator, then tell me what its display shows.",
  });
  let approvals = 0,
    nudges = 0,
    messages: Awaited<ReturnType<typeof api.messages.list>>["messages"] = [];
  const until = Date.now() + 170_000;
  while (Date.now() < until && approvals < 14) {
    ({ messages } = await api.messages.list({ threadId }));
    if (messages.some((m) => m.status === "queued" || m.status === "running")) {
      await new Promise((r) => setTimeout(r, 400));
      continue;
    }
    const waiting = messages.flatMap((m) => m.actions).find((a) => a.status === "waiting");
    if (waiting) {
      approvals++;
      await api.approvals.approve({ id: waiting.id });
      await new Promise((r) => setTimeout(r, 300));
      continue;
    }
    if (/\b42\b/.test(messages.at(-1)?.text ?? "") && pressed.includes("=")) break;
    if (nudges++ >= 2) break;
    await api.messages.send({ threadId, text: "go" });
  }
  const replies = messages.filter((m) => m.author === "bot");
  console.log(
    `trial ${n}: pressed=${pressed.join("")} approvals=${approvals} goNeeded=${nudges} finished=${/\b42\b/.test(replies.at(-1)?.text ?? "") && pressed.includes("=")} replies=${replies.length}`,
  );
  for (const r of replies.slice(1, 4))
    console.log("   >", r.status, r.text.replace(/\s+/g, " ").slice(0, 170));
}
await Promise.all(
  [1, 2, 3].map((n) => trial(n).catch((e) => console.log(n, String(e).slice(0, 300)))),
);
process.exit(0);
