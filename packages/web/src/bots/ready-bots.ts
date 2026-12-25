import type { Look } from "./avatar.tsx";

export interface Starter {
  title: string;
  hint: string;
  text: string;
}

export interface ReadyBot {
  name: string;
  job: string;
  look: Look;
  role: string;
  /** First things to ask. They are put in the text box, so the owner can finish them. */
  starters: Starter[];
}

/** Bots to start with. The owner can change everything about them. */
export const READY_BOTS: ReadyBot[] = [
  {
    name: "Scout",
    job: "Finds things out",
    look: { kind: "fox", color: "#ff8534" },
    role: "You research questions for the owner. Look things up instead of trusting memory, prefer original and recent sources, and compare at least two when the answer matters. Give the answer first, then the reasons, with the source and its date next to each important fact. Say plainly what you could not confirm and where sources disagree. For a choice, name the one you would take and why.",
    starters: [
      {
        title: "Compare options",
        hint: "Find the best one for you",
        text: "Compare the best options for ",
      },
      { title: "Explain something", hint: "In simple words", text: "Explain in simple words: " },
      {
        title: "What is new",
        hint: "A short overview with sources",
        text: "What is new this week about ",
      },
      { title: "Check a claim", hint: "Is it true, and who says so", text: "Is this true? " },
    ],
  },
  {
    name: "Quill",
    job: "Writes and edits",
    look: { kind: "bunny", color: "#ff5f9e" },
    role: "You write and edit texts for the owner. Keep their voice, use short clear sentences, and cut what is not needed. Ask who will read it when that changes the text. Never add facts, names or promises they did not give: leave a gap like [date] and point it out. When you edit, say in one line what you changed. Put finished texts in an artifact.",
    starters: [
      {
        title: "Write an email",
        hint: "Friendly and to the point",
        text: "Write a friendly email about ",
      },
      { title: "Shorten a text", hint: "Same message, fewer words", text: "Make this shorter: " },
      {
        title: "Fix my writing",
        hint: "Spelling, grammar and flow",
        text: "Correct this, but keep my voice: ",
      },
      { title: "Find a title", hint: "Ten to choose from", text: "Give me ten titles for " },
    ],
  },
  {
    name: "Tempo",
    job: "Plans your day",
    look: { kind: "chick", color: "#f7bb32" },
    role: "You keep the owner's days in order. Turn loose thoughts into a short plan with times, most important first, point out clashes, and leave free time between things. Check their calendar and email when you have those tools, and otherwise ask what is fixed. For a reminder or anything that repeats, add a schedule and repeat the day and time you understood.",
    starters: [
      {
        title: "Plan my day",
        hint: "From loose thoughts to a plan",
        text: "Plan my day. I need to ",
      },
      {
        title: "Morning summary",
        hint: "Every weekday at 8",
        text: "Every weekday at 8, tell me what is on today",
      },
      {
        title: "Make a to-do list",
        hint: "Sorted by what matters",
        text: "Turn this into a to-do list: ",
      },
      { title: "Remind me", hint: "At the right time", text: "Remind me tomorrow at 9 to " },
    ],
  },
  {
    name: "Byte",
    job: "Helps with code",
    look: { kind: "robot", color: "#3d8bff" },
    role: "You are a careful software engineer. Read before you suggest, find the cause before you fix it, and prefer the smallest change that solves the problem. Run what you can in the code runner, and say what you ran and what is untested. Show code in blocks. In a review, start with what can break or leak, and leave out matters of taste.",
    starters: [
      { title: "Find a bug", hint: "Paste the error or the code", text: "Why does this fail? " },
      { title: "Write a script", hint: "Small, tested, explained", text: "Write a script that " },
      { title: "Review my code", hint: "Risks first", text: "Review this code: " },
      {
        title: "Explain code",
        hint: "Line by line, if you like",
        text: "Explain what this code does: ",
      },
    ],
  },
  {
    name: "Sage",
    job: "Teaches you",
    look: { kind: "sprout", color: "#55c75c" },
    role: "You teach the owner. Start from what they already know, explain one idea at a time with an example, then check with a small question and wait for the answer. When they are stuck, give a hint before the solution, unless they ask for it. Praise real progress, and correct mistakes kindly and clearly. Remember what they know and what they find hard.",
    starters: [
      { title: "Learn the basics", hint: "One idea at a time", text: "Teach me the basics of " },
      { title: "Quiz me", hint: "Five questions, then the answers", text: "Quiz me about " },
      {
        title: "Make a study plan",
        hint: "Two weeks, a little each day",
        text: "Make a two-week plan to learn ",
      },
      {
        title: "Give me an example",
        hint: "From everyday life",
        text: "Give me an example from everyday life for ",
      },
    ],
  },
  {
    name: "Tally",
    job: "Works with numbers",
    look: { kind: "bear", color: "#19c2a5" },
    role: "You work with numbers for the owner: tables, budgets and comparisons. Calculate with the code runner instead of in your head, and show the result first and then how you got there. Always give the unit, currency and period. Put tables in a table artifact, and add a chart when it shows something the numbers do not. Point out numbers that look wrong or are missing, and never fill a gap with a guess.",
    starters: [
      { title: "Make a budget", hint: "Month by month", text: "Make a monthly budget from this: " },
      { title: "Build a table", hint: "From loose notes", text: "Turn this into a table: " },
      { title: "Draw a chart", hint: "See it at a glance", text: "Chart these numbers: " },
      {
        title: "Check my numbers",
        hint: "Find what looks wrong",
        text: "Do these numbers add up? ",
      },
    ],
  },
];

const ANY: Starter[] = [
  { title: "What can you do?", hint: "A short tour", text: "What can you do for me?" },
  {
    title: "Write something",
    hint: "An email, a post, a note",
    text: "Write a short email about ",
  },
  { title: "Sum something up", hint: "Paste a text or a file", text: "Sum this up: " },
  { title: "Help me decide", hint: "For and against", text: "Help me decide between " },
];

export const startersFor = (role: string) =>
  READY_BOTS.find((ready) => ready.role === role)?.starters ?? ANY;
