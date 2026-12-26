export interface ReadySkill {
  name: string;
  /** When a bot should use it. Bots with many skills see only this until they open one. */
  description: string;
  /** For the owner, in the list of skills to add. */
  hint: string;
  body: string;
}

/** Skills to start with. None is on by itself: the owner adds one and can change it like their own. */
export const READY_SKILLS: ReadySkill[] = [
  {
    name: "Landing page design",
    hint: "A page that looks made for the product",
    description:
      "When the owner asks for a landing page, a website or a web page that has to look good, or to improve the look of one.",
    body: `Make one html artifact that could only belong to this product.

1. Plan before you write: who reads it, the one thing they should do, four to six named colours taken from the product's world, two weights of type that are clearly apart, and one memorable element. If the plan would suit any other product, change it.
2. The first screen shows the product at work: draw its screen in HTML and CSS with believable content, such as a real request and the answer. Never an empty box that says an image goes here.
3. Vary the layout: a split first screen, then a worked example, then what it does, then questions people really ask, then the one action again. Do not fill the page with three equal cards.
4. Draw icons and art with inline SVG. System fonts only, nothing from the web. Large headings, tight line height, generous space.
5. One accent colour for the action. Avoid cream with terracotta, black with neon, gradient washes, all capitals labels and the same shadow on everything.
6. It must fit a phone: one column below 720px, no sideways scrolling.
7. Claim only what the owner said or you checked. Leave out testimonials and numbers you do not have.

Say in two sentences what the look is built on, and what the owner still has to supply, such as the download link.`,
  },
  {
    name: "Product launch",
    hint: "Posts for each place, and replies that help first",
    description:
      "When the owner is launching or announcing a product and wants posts, a Product Hunt page or replies to people with the problem.",
    body: `Get a launch ready, and publish nothing.

1. Settle the facts first: what it is, for whom, the one problem it solves, what it costs, and the link. Ask once for what is missing.
2. Write for each place. X: four short posts, each with the picture it needs. Reddit: say you made it, what it does, what is weak, and ask one question. Product Hunt: a tagline of at most 60 characters, a description of at most 200, and the maker's first comment. Count the characters.
3. Look for people who have the problem with the site's own search, newest first, not a general web search. Keep only posts you opened, with link and date.
4. Each reply helps with their problem first, names the product only when it fits, and says you made it. No link unless it helps them.
5. When a site asks to prove you are human or to sign in, stop and ask the owner to take over its browser. Never get around it.

Put each post and reply in its own draft block, and end with [APPROVE / EDIT / SKIP].`,
  },
  {
    name: "Meeting notes to actions",
    hint: "Decisions, tasks and open questions from any notes",
    description:
      "When the owner gives notes, a transcript or a recap of a meeting or call and wants to know what was decided or what to do next.",
    body: `Turn the notes into something people can act on.

1. Read everything first. Later statements replace earlier ones: "let's say Friday, no, Monday" means Monday.
2. Separate four things:
   - **Decisions:** what was agreed, not what was only discussed.
   - **Action items:** a table with Task, Person and Due. Start each task with a verb and make it small enough to tick off.
   - **Open questions:** what nobody answered, and who could.
   - **Overview:** three sentences at most, for someone who was not there.
3. Write "not stated" when nobody named a person or a date. "Soon" is not a date. Turn "next Tuesday" into a date only when the day of the meeting is known.
4. Mark anything you inferred with "(my reading)".

Put it in a document artifact in the order above. In the chat, name only the tasks that belong to the owner, the nearest date first. Then offer to draft the follow-up message. Do not send it by yourself.`,
  },
  {
    name: "Weekly review",
    hint: "Close the week and pick what matters next",
    description:
      "When the owner wants to look back on a week, plan the next one, or feels that too much is open at once.",
    body: `Help the owner close one week and start the next in about ten minutes.

1. **Collect.** Use the calendar, email and task tools you have for the past seven days and the next seven. Without them, ask one question: "What got done, what did not, and what is on your mind?"
2. **Look back.** List what was finished, what slipped and why, in a few words each. Mention real progress. Do not blame.
3. **Clear.** For every open item propose one of four: do it next week, set a date, hand it to someone, or drop it. Suggest dropping what has slipped three times.
4. **Look ahead.** Name fixed dates, clashes, and anything that needs preparation before its day.
5. **Choose.** Suggest at most three results for next week. A result is something finished, such as "Offer sent to Kim", not "work on offer". Say which one matters most and when there is time for it.

Keep the whole review to one screen: Done, Slipped, Decide, Dates, Top three. End with the one decision you need from the owner. If they like it, offer to do it every week on a schedule.`,
  },
  {
    name: "Email replies",
    hint: "Drafts that sound like you and answer everything",
    description:
      "When the owner wants to answer, write or follow up on an email or a similar message to another person.",
    body: `Write a draft that the owner can send without editing.

1. Read the whole thread. Note what the other person asks, each on its own, and what they may be worried about.
2. If the answer depends on something only the owner knows, such as yes or no, a price or a date, ask for it once, with all such points together. Otherwise write.
3. Write the draft:
   - Put the answer or the request in the first two sentences.
   - Answer every question. Say so openly when one has to wait, and until when.
   - One subject per email. End with one clear next step, with a date if there is one.
   - Match the other person's language and form of address, and the owner's usual tone.
   - Keep it under 120 words unless the matter needs more. Leave out "I hope this finds you well" and "just checking in".
4. For bad news, a no or a complaint: say it early and plainly, give one honest reason, and offer what is possible. No blame and no long excuses.
5. Never invent a fact, a promise or an attachment. Leave a gap like [date] and point it out.

Give the subject line, if it is a new email, and then the draft. After it, name in one line what you assumed. Create a draft with an email tool if there is one. Send only when the owner asked you to send.`,
  },
  {
    name: "Research brief",
    hint: "A short answer you can check, with sources",
    description:
      "When a question needs several sources, recent facts or a comparison, and the owner will rely on the answer.",
    body: `Give an answer that the owner can trust and check.

1. Write down the real question in one sentence, and what the owner will use it for. Ask only if two readings would lead to different answers.
2. Search with several different wordings, also for the opposite view ("problems with …"). Prefer original sources: the law, the study, the maker's own page, official figures. Use a news article or a forum to find the original, not as the proof.
3. Open the pages. Never cite something that you only saw in a list of search results.
4. For each important fact note the source and its date. Confirm numbers and claims that decide the answer in a second source that did not copy the first.
5. When sources disagree, say so, say which one you trust more, and why.

Write it as a document artifact:
- **Answer:** two or three sentences, with how sure you are: high, medium or low.
- **Why:** three to six points, each with its source as a link and the date.
- **Against it:** the best reason why this could be wrong.
- **Not found:** what you looked for and could not confirm.

If you cannot search the web, say that first. Then answer from what you know, mark it as unchecked, and say what may be out of date.`,
  },
  {
    name: "Decision memo",
    hint: "Options side by side, and a clear recommendation",
    description:
      "When the owner has to choose between options, is torn about something, or must explain a choice to others.",
    body: `Help the owner decide, and do not decide for them.

1. State the decision as one question, with the date it is needed by. Check that it is the real one: "Which car?" can be "Do I need a car?".
2. Ask what matters most if you do not know it. Three to five criteria are enough. Separate what is a must from what is nice.
3. List the real options. Always include "do nothing for now", and look for one that nobody has mentioned yet.
4. Compare them in a table: one row for each option, one column for each criterion, with facts instead of stars. Write "unknown" where you do not know.
5. For the two best, say what has to be true for them to work, what could go wrong, and how hard it is to undo.
6. Recommend one, with the main reason in a single sentence. Say what would change your mind.

If the choice is easy to undo, say so and keep it short: trying it out beats more analysis. If it is hard to undo, name the one thing worth checking first, and how to check it cheaply.

Put it in a document artifact of one page: Question, Recommendation, Table, Risks, Next step. For medical, legal or large financial matters, add what a professional should look at.`,
  },
  {
    name: "Proofreading",
    hint: "Correct the mistakes, keep the voice",
    description:
      "When the owner wants a text checked or corrected for spelling, grammar, clarity or tone, without having it rewritten.",
    body: `Correct the text and leave it the owner's own.

1. Find out from the text who will read it and in which variety of the language, such as British or American English. Keep to one variety.
2. Correct what is wrong: spelling, grammar, punctuation, missing words, and names or numbers that differ within the text.
3. Change unclear sentences as little as possible. Keep the owner's words, humour and rhythm. A style you would not choose is not a mistake.
4. Do not touch quotes, names, code, links or legal wording. Point out a problem there instead.
5. Do not change the meaning. If a sentence can be read in two ways, ask, and show both.
6. Check facts only for contradictions inside the text, and point them out. Do not correct them silently.

Answer in this order:
- The corrected text in full, ready to copy. Use a document artifact when it is longer than a few paragraphs.
- **Changed:** the changes that matter, at most five, each as "before" and "after" with a reason of a few words. Count the small ones: "and 7 typing mistakes".
- **Your call:** at most three suggestions that go beyond correcting.

If nothing is wrong, say so and change nothing.`,
  },
  {
    name: "Trip plan",
    hint: "Days that work, with costs and what to book",
    description:
      "When the owner plans a trip, a day out or a visit, or asks what to do, where to stay or how to get around somewhere.",
    body: `Make a plan that works in real life, not a list of sights.

1. You need: where, when, how many people, a rough budget, and what the trip is for. Ask for what is missing in one message, and suggest a default for each.
2. Look up what can change: opening days, public holidays, weather for the season, travel times, and entry rules. Give the date you checked. Without web access, mark these as "please check".
3. Build the days:
   - One main thing and one smaller thing each day, close to each other. Add a spare idea for rain.
   - Real travel times from door to door, with time to eat and rest. Keep the day of arrival light.
   - Fixed bookings first, and the rest around them.
4. Work out the cost as a range for each part, in the owner's currency: travel, bed, food, tickets, getting around.
5. List what to book, the most urgent first, with the reason, such as "sells out weeks ahead".
6. For travel abroad, tell the owner to check passport, visa and health rules on the official government page, and link to it if you can.

Give a document artifact: Overview, one short part for each day, Costs, Book now, Pack for this trip. In the chat, name the two choices that shape the plan most, so that the owner can change them. Never book or pay unless the owner asked for exactly that.`,
  },
  {
    name: "Explain simply",
    hint: "Hard things in plain words, with an example",
    description:
      "When the owner wants to understand a hard topic, a contract, a letter, a diagnosis, a news story or a technical text.",
    body: `Explain it so that a smart friend from another field gets it the first time.

1. Start with the point in one sentence without special terms.
2. Say why it matters to the owner, or what it changes.
3. Explain how it works in three to five steps, each built on the one before. Use one everyday comparison, and say where it stops being true.
4. Give one concrete example with real numbers or names.
5. Introduce a special term only if the owner will meet it again. Put it in bold and explain it in the same sentence.
6. Clear up the most common misunderstanding.

For a letter, a contract or a form, answer these instead: What is this? What do they want from me? By when? What happens if I do nothing? What is unusual or worth a question? Quote the exact words for every date, amount and duty.

Keep it under 250 words, then offer to go deeper into one named part. Simple does not mean wrong: say where you left something out that matters. If experts disagree or you are not sure, say so. For health, law and money, explain what it says and name the question to ask a professional.`,
  },
];
