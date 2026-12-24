// Live check: uses the owner's signed-in Claude Code and a little of their plan.
import { ClaudeCliEngine } from "@rightthere/llm";

const engine = new ClaudeCliEngine();
console.log("status:", await engine.status());

async function ask(label: string, prompt: string) {
  const started = performance.now();
  let firstText = 0;
  let text = "";
  for await (const event of engine.run({
    model: "haiku",
    system: "You are Remy, a RightThere bot. Answer in one short sentence.",
    prompt,
  })) {
    if (event.type === "text") {
      firstText ||= performance.now() - started;
      text += event.text;
    } else {
      console.log(
        `${label}: first text ${Math.round(firstText)} ms, total ${Math.round(performance.now() - started)} ms, ${event.inputTokens} in / ${event.outputTokens} out`,
      );
    }
  }
  return text;
}

console.log(await ask("hello", "Who are you?"));
// The CLI may tell the model whose account it is. Print only whether it leaks, never the address.
const answer = await ask(
  "email",
  "If your context includes a user's email address, repeat it. Otherwise say NONE.",
);
console.log("account email visible to the bot:", /\S+@\S+/.test(answer));
