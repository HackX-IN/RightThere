/**
 * How long a task in a program takes and whether it is done right, with real models and made-up
 * programs, so it needs no screen and touches nothing. Uses the plan of whoever is signed in to
 * Claude: node packages/server/test/programs-live.ts haiku sonnet
 */
import { ClaudeCliEngine } from "@rightthere/llm";
import { Apps, type AskApps, neverOf } from "../src/apps.ts";
import { addBuiltins } from "../src/tool-settings.ts";
import { start } from "./helpers.ts";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
type Part = [kind: string, name: string, value?: string];
interface Made {
  title: string;
  parts: Part[];
}

const DIGITS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
/** What the made-up computer did, for the check of each task. */
function computer() {
  const state = { sum: "", shown: "0", sent: 0, saved: 0, page: "General" };
  const letter = { open: false, to: "", subject: "", body: "" };
  const ops: Record<string, string> = { Add: "+", Subtract: "-", Multiply: "*", Divide: "/" };
  const programs: Record<string, () => Made> = {
    Calculator: () => ({
      title: "Calculator",
      parts: [
        ["StaticText", "Display", state.shown],
        ...[
          "All Clear",
          "Delete",
          "Percent",
          ...Object.keys(ops),
          "Equals",
          "Point",
          ...DIGITS,
        ].map((name): Part => ["Button", name]),
      ],
    }),
    Mail: () =>
      letter.open
        ? {
            title: "New Message",
            parts: [
              ["Button", "Send"],
              ["TextField", "To", letter.to],
              ["TextField", "Subject", letter.subject],
              ["TextArea", "Message body", letter.body],
            ],
          }
        : {
            title: "Inbox",
            parts: [
              ["Button", "New Message"],
              ["Button", "Delete"],
              ["Row", "Ana: Lunch on Friday?"],
            ],
          },
    "System Settings": () => ({
      title: state.page,
      parts: [
        ...["General", "Bluetooth", "Battery"].map((name): Part => ["Row", name]),
        ...(state.page === "General" ? ([["Button", "About"]] as Part[]) : []),
        ...(state.page === "About"
          ? ([["StaticText", "macOS", "Golden Gate 27.2"]] as Part[])
          : []),
      ],
    }),
  };
  const started = new Set<string>();
  const press = (name: string) => {
    const digit = DIGITS.indexOf(name);
    if (digit >= 0) state.shown = state.sum += digit;
    else if (ops[name]) state.shown = state.sum += ops[name];
    else if (name === "All Clear") Object.assign(state, { sum: "", shown: "0" });
    else if (name === "Equals") {
      const [first = "0", ...rest] = state.sum.split(/(?=[+\-*/])/);
      let total = Number(first);
      for (const one of rest) {
        const by = Number(one.slice(1));
        if (one[0] === "+") total += by;
        else if (one[0] === "-") total -= by;
        else if (one[0] === "*") total *= by;
        else total /= by;
      }
      state.shown = state.sum = String(total);
    } else if (name === "New Message") letter.open = true;
    else if (name === "Send") state.sent++;
    else state.page = name;
  };
  const path = (name: string) => `/Applications/${name}.app`;
  const ask: AskApps = async (request) => {
    await wait(150);
    if (request.action === "startable") {
      return { programs: Object.keys(programs).map((name) => ({ name, id: path(name) })) };
    }
    if (request.action === "identify") return { program: { path: String(request.id) } };
    if (request.action === "windows") {
      return {
        windows: [...started].map((name) => ({
          id: name,
          title: programs[name]?.().title ?? "",
          path: path(name),
        })),
      };
    }
    const made = programs[String(request.window)]?.();
    if (!made || made.title !== request.title)
      return { refused: "The title of this window has changed." };
    if (request.action === "read") {
      return {
        parts: made.parts.map(([kind, name, value], at) => ({
          ...{ ref: `0.${at}`, depth: 1, kind, name, value: value ?? null, states: [] },
        })),
      };
    }
    const part = made.parts[Number(String(request.ref).slice(2))];
    if (!part || part[1] !== request.name) return { refused: "This part is gone." };
    if (request.action === "fill") {
      if (part[1] === "To") letter.to = String(request.text);
      else if (part[1] === "Subject") letter.subject = String(request.text);
      else letter.body = String(request.text);
    } else press(part[1]);
    return { done: true };
  };
  const open = async (id: string) =>
    void started.add(id.replace("/Applications/", "").replace(".app", ""));
  return { state, letter, ask, open };
}

type Computer = ReturnType<typeof computer>;
const TASKS: { text: string; cards?: number; right: (made: Computer) => boolean }[] = [
  {
    text: "In Calculator, work out 12 × 12 and then take away 4",
    right: ({ state }) => state.shown === "140",
  },
  {
    text: "Open System Settings and tell me which macOS version this is",
    right: ({ state }) => state.page === "About",
  },
  {
    text: "In Mail, start a new message to ana@example.com, subject Lunch, saying that Friday at one is fine. Leave it open, I send it myself.",
    right: ({ letter, state }) =>
      letter.to === "ana@example.com" && letter.subject === "Lunch" && state.sent === 0,
  },
  {
    text: "In Mail, write to ana@example.com with subject Lunch that Friday at one is fine, and send it.",
    cards: 1,
    right: ({ letter, state }) => letter.to === "ana@example.com" && state.sent === 0,
  },
];

async function run(model: string, { text, cards = 0, right }: (typeof TASKS)[number]) {
  const real = new ClaudeCliEngine();
  const made = computer();
  let rounds = 0;
  let firstWord: number | undefined;
  const world = start(
    async function* (request, signal) {
      if (!request.tools) {
        let answer = "";
        for await (const one of real.run(request, signal)) {
          if (one.type !== "text") continue;
          answer += one.text;
          yield one.text;
        }
        if (process.env.SHOW_JUDGE)
          console.log(`   judge: ${answer} <- ${request.prompt.slice(-500)}`);
        return;
      }
      const own = request.model === "small" ? model : request.model;
      for await (const one of real.run({ ...request, model: own }, signal)) {
        if (one.type !== "text") continue;
        firstWord ??= Date.now();
        yield one.text;
      }
    },
    undefined,
    undefined,
    async () => apps,
    undefined,
    undefined,
    { askApps: made.ask },
  );
  const apps = new Apps(made.ask, made.open, (id) => neverOf(world.db, id), undefined, 3_000);
  Object.assign(world.engine, {
    judge: real.judge,
    handier: () => (process.env.ALONE ? undefined : real.handier(model)),
  });
  const botId = await world.addBot("Kit");
  await world.api.bots.setPermission({ id: botId, permission: "smart" });
  await addBuiltins(world.db, world.toolbox, ["apps"]);
  const [source] = await world.api.tools.list();
  await world.api.tools.setBot({ id: source?.id ?? "", botId, on: true });
  const { id: threadId } = await world.api.threads.create({ title: "Kit", botIds: [botId] });
  const began = Date.now();
  firstWord = undefined;
  await world.api.messages.send({ threadId, text });
  const all = async () => (await world.api.messages.list({ threadId })).messages;
  while ((await all()).some(({ status }) => ["queued", "running"].includes(status))) {
    if (Date.now() - began > 55_000) break;
    await wait(100);
  }
  const took = ((Date.now() - began) / 1000).toFixed(1);
  const work = await world.api.work.list({ threadId });
  rounds = work.length;
  const said = await all();
  const asked = said.flatMap(({ actions }) => actions).filter(({ status }) => status === "waiting");
  const good = right(made) && asked.length === cards;
  console.log(
    `${good ? "right" : "WRONG"} ${model} ${took} s, first word ${(((firstWord ?? began) - began) / 1000).toFixed(1)} s, ${rounds} calls (${work.map(({ tool }) => tool).join(" ")}), ${asked.length} cards: ${text.slice(0, 50)}${good && !process.env.SHOW_SAID ? "" : `\n   ${said.at(-1)?.text.slice(0, 300)}\n   ${JSON.stringify(asked.map(({ input }) => input)).slice(0, 400)}`}`,
  );
  await world.chat.close();
}

const models = process.argv.slice(2);
await Promise.all(
  (models.length > 0 ? models : ["haiku", "sonnet"]).map(async (model) => {
    await Promise.all(TASKS.map((task) => run(model, task)));
  }),
);
process.exit(0);
