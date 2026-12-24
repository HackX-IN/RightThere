// Makes the three direction mockups the owner chooses from: node docs/design/build-directions.mjs <out>
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? ".";
const icon = (d, size = 18) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  plus: icon('<path d="M12 5v14M5 12h14"/>'),
  search: icon('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>'),
  send: icon('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  stop: icon('<rect x="7" y="7" width="10" height="10" rx="1.5"/>'),
  settings: icon(
    '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  ),
  close: icon('<path d="m6 6 12 12M18 6 6 18"/>'),
  copy: icon(
    '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5H6a2 2 0 0 0-2 2v9"/>',
  ),
  table: icon('<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 10h16M10 10v9"/>'),
  memory: icon('<path d="M6 4h12v16l-6-4-6 4z"/>'),
};

const bots = [
  { id: "remy", name: "Remy", job: "Meals and recipes" },
  { id: "kit", name: "Kit", job: "Shopping and errands", busy: true },
  { id: "nora", name: "Nora", job: "Trips and plans" },
  { id: "otis", name: "Otis", job: "Reading and research" },
];
const chats = [
  { title: "Saturday dinner", who: ["remy", "kit"], when: "Now", on: true },
  { title: "Lisbon in March", who: ["nora"], when: "14:20" },
  { title: "Heat pump options", who: ["otis"], when: "Wed" },
  { title: "Weeknight meals", who: ["remy"], when: "Mon" },
];
const talk = [
  {
    from: "you",
    text: "Six people on Saturday, one is vegetarian. @Remy pick a main, then get @Kit to make the list.",
  },
  {
    from: "remy",
    text: "Baked aubergine with tomato and feta. It feeds six from two trays, and everyone can eat it. I left onions out, because you never eat them.<br><br><b class=m>@Kit</b> please list what to buy for six.",
  },
  {
    from: "kit",
    text: "Here is the list, grouped by aisle. The feta is the only thing worth buying fresh on Saturday.",
    art: true,
  },
  { from: "you", text: "Add dessert. Nothing that needs an oven." },
  {
    from: "kit",
    text: "Lemon and yoghurt pots work, and you already have lemons on the list. Adding",
    busy: true,
  },
];
const rows = [
  ["Aubergines", "4 large", "Vegetables"],
  ["Tomatoes, tinned", "3 tins", "Tins"],
  ["Lemons", "5", "Fruit"],
  ["Basil", "2 bunches", "Vegetables"],
  ["Feta", "400 g", "Dairy"],
  ["Bread", "2 loaves", "Bakery"],
];
const name = (id) => bots.find((bot) => bot.id === id)?.name ?? "You";

/** Each direction supplies its look and how a bot is drawn. The layout stays the same. */
function page({ title, fonts, css, face, logo }) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title>
<link href="https://fonts.googleapis.com/css2?${fonts}&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0}body{height:100vh;display:grid;grid-template-columns:264px 1fr 372px;font-size:15px;line-height:1.5;overflow:hidden}
button{font:inherit;color:inherit;background:none;border:0;display:inline-flex;align-items:center;gap:8px;cursor:pointer}
nav{padding:20px 14px;display:flex;flex-direction:column;gap:26px;min-height:0}.brand{display:flex;align-items:center;justify-content:space-between;padding:0 8px;font-size:19px}
.brand span{display:flex;gap:10px;align-items:center}h2{font-size:13px;font-weight:600;display:flex;justify-content:space-between;align-items:center;padding:0 8px 8px}
.row{display:flex;gap:11px;align-items:center;width:100%;padding:7px 8px;border-radius:8px;text-align:left}.row>div{flex:1;min-width:0}.row b,.row small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.35}
.row b{font-weight:600}.row small{font-size:13px}.faces{display:flex}.foot{margin-top:auto}time{font-size:12.5px}
main{display:flex;flex-direction:column;min-width:0;min-height:0}header{display:flex;align-items:center;gap:12px;padding:16px 28px;height:68px}header h1{font-size:19px;flex:1;line-height:1.2}
.talk{flex:1;padding:20px 28px 8px;display:flex;flex-direction:column;gap:22px;justify-content:flex-end;min-height:0}.msg{display:flex;gap:14px;max-width:660px}.msg .t{max-width:62ch}.who{font-weight:600;margin-bottom:2px}
.chip{margin-top:10px;padding:9px 12px;border-radius:8px;display:inline-flex;gap:10px;align-items:center;font-weight:600;font-size:14px}
.box{margin:18px 28px 24px;border-radius:14px;padding:12px 12px 12px 16px;display:flex;align-items:flex-end;gap:12px}.box p{flex:1;padding:7px 0}.go{width:38px;height:38px;border-radius:10px;justify-content:center}
.busy{display:inline-block;width:8px;height:17px;vertical-align:-3px;margin-left:4px;border-radius:1px}
aside{padding:0 22px 22px;display:flex;flex-direction:column;min-height:0}aside header{padding:16px 0;gap:14px}aside h1{font-size:17px}table{border-collapse:collapse;width:100%;font-size:14px;font-variant-numeric:tabular-nums}th{font-weight:600;font-size:13px;text-align:left;padding:8px 6px}td{padding:10px 6px}td:first-child,th:first-child{padding-left:0}
.mem{margin-top:26px}.mem h2{padding-left:0}.mem p{font-size:14px;display:flex;gap:10px;padding:4px 0}.mem svg{flex:none;margin-top:2px}
${css}</style>
<body><nav><div class="brand"><span>${logo}<strong>RightThere</strong></span><button aria-label="Search">${I.search}</button></div>
<section><h2>Bots <button aria-label="New bot">${I.plus}</button></h2>${bots.map((b) => `<button class="row">${face(b.id, 34, b.busy)}<div><b>${b.name}</b><small>${b.busy ? "Writing in Saturday dinner" : b.job}</small></div></button>`).join("")}</section>
<section><h2>Chats <button aria-label="New chat">${I.plus}</button></h2>${chats.map((c) => `<button class="row${c.on ? " on" : ""}"><div><b>${c.title}</b><small>${c.who.map(name).join(", ")}</small></div><time>${c.when}</time></button>`).join("")}</section>
<button class="row foot">${I.settings}<div><b>Settings</b><small>Claude Code connected</small></div></button></nav>
<main><header><h1>Saturday dinner</h1><span class="faces">${face("remy", 28)}${face("kit", 28, true)}</span><button class="stop">${I.stop} Stop</button></header>
<div class="talk">${talk.map((m) => `<div class="msg ${m.from}">${m.from === "you" ? "" : face(m.from, 34, m.busy)}<div class="t"><div class="who">${name(m.from)}</div>${m.text.replace(/@(Remy|Kit)(?!<)/g, "<b class=m>@$1</b>")}${m.busy ? '<i class="busy"></i>' : ""}${m.art ? `<br><button class="chip">${I.table} Shopping list, 6 items</button>` : ""}</div></div>`).join("")}</div>
<div class="box"><p>Message Remy and Kit. Use @ to choose one.</p><button class="go" aria-label="Send">${I.send}</button></div></main>
<aside><header><h1>Shopping list</h1><button aria-label="Copy">${I.copy}</button><button aria-label="Close">${I.close}</button></header>
<table><tr><th>Item<th>Amount<th>Aisle</tr>${rows.map((r) => `<tr><td>${r[0]}<td>${r[1]}<td>${r[2]}</tr>`).join("")}</table>
<div class="mem"><h2>What Kit remembers</h2><p>${I.memory} You shop on Saturday mornings.</p><p>${I.memory} The nearest market closes at 14:00.</p></div></aside></body></html>`;
}

// 1. Signal flags: every bot flies its own flag. The flag marks who speaks and lifts while working.
const flags = {
  remy: '<path fill="#f4c430" d="M0 0h36v36H0z"/><path fill="#c8322b" d="M0 0h36L0 36z"/>',
  kit: '<path fill="#fff" d="M0 0h36v36H0z"/><path fill="#1257a8" d="M0 0h18v18H0zM18 18h18v18H18z"/>',
  nora: '<path fill="#1257a8" d="M0 0h36v36H0z"/><path fill="#fff" d="M9 9h18v18H9z"/><path fill="#c8322b" d="M14 14h8v8h-8z"/>',
  otis: '<path fill="#f4c430" d="M0 0h36v36H0z"/><path fill="#16202c" d="M12 0h12v36H12z"/>',
};
const signal = {
  title: "Signal",
  fonts: "family=Archivo:wdth,wght@100..112,400..700",
  logo: `<svg width="22" height="22" viewBox="0 0 36 36" aria-hidden="true"><path fill="#f4c430" d="M0 0h36v36H0z"/><path fill="#fff" d="M18 0h18v36z"/></svg>`,
  face: (id, size, busy) =>
    `<svg class="flag${busy ? " up" : ""}" width="${size}" height="${size}" viewBox="0 0 36 36" aria-hidden="true">${flags[id]}</svg>`,
  css: `body{font-family:Archivo,sans-serif;background:#fff;color:#14263a}strong,h1{font-weight:700;font-stretch:108%;letter-spacing:-.01em}
.flag{flex:none;border-radius:4px;outline:1px solid #14263a22;outline-offset:-1px}.up{transform:translateY(-3px) rotate(-5deg)}nav{background:#0b3f73;color:#fff}nav small,nav time{color:#bcd5ec}nav .on{background:#fff;color:#14263a}nav .on small,nav .on time{color:#47607a}
main{background:#fff}main>header,aside header{border-bottom:1px solid #d5dfe9}aside{background:#eaf1f7}.faces{gap:6px}.stop{color:#b02620;font-weight:600}.m{color:#0b57a4}
.you{align-self:flex-end;background:#eaf1f7;padding:12px 16px;border-radius:12px;max-width:520px}.you .who{display:none}.chip{background:#eaf1f7;color:#0b3f73}.box{border:1.5px solid #8fa8c0}.box p{color:#51677d}.go{background:#0b3f73;color:#fff}.busy{background:#0b57a4}
th{color:#47607a;border-bottom:1.5px solid #14263a}td{border-bottom:1px solid #cbd8e4}td:nth-child(3){color:#47607a}.mem svg{color:#0b57a4}`,
};

// 2. Lit windows: a bot is a window in the building opposite. It lights up while the bot is working.
const panes = {
  remy: '<path d="M18 4v28M4 18h28"/>',
  kit: '<path d="M4 13h28M18 13v19"/>',
  nora: '<path d="M4 18a14 14 0 0 1 28 0M18 4v28M4 18h28"/>',
  otis: '<path d="M13 4v28M23 4v28"/>',
};
const windows = {
  title: "Lit windows",
  fonts: "family=Figtree:wght@400..700&family=Bricolage+Grotesque:opsz,wght@12..96,500..700",
  logo: `<svg width="22" height="22" viewBox="0 0 36 36" aria-hidden="true"><rect x="3" y="3" width="30" height="30" rx="3" fill="#ffc560"/><path d="M18 3v30M3 18h30" stroke="#2a1a33" stroke-width="3.4"/></svg>`,
  face: (id, size, busy) =>
    `<svg class="win${busy ? " lit" : ""}" width="${size}" height="${size}" viewBox="0 0 36 36" fill="none" stroke-width="2.4" aria-hidden="true"><path class="pane" d="${id === "nora" ? "M4 32V18a14 14 0 0 1 28 0v14z" : "M4 4h28v28H4z"}"/>${id === "nora" ? '<path d="M18 4v28M4 19h28"/>' : panes[id]}</svg>`,
  css: `body{font-family:Figtree,sans-serif;background:#2a1a33;color:#f6ecf0}strong,h1{font-family:"Bricolage Grotesque",sans-serif;font-weight:650;letter-spacing:-.015em}
.win{flex:none;stroke:#d9b7cf}.win .pane{fill:#4a3157}.lit{stroke:#5b3410}.lit .pane{fill:#ffc560}nav{background:#1f1227}nav small,nav time{color:#c3a9bf}nav .on{background:#3a2546}.faces{gap:7px}
aside{background:#fff3dc;color:#33203a}aside header{border-bottom:1px solid #e3cfa6}.stop{color:#ffb3a1;font-weight:600}.m{color:#ffc560}.you{align-self:flex-end;background:#452d53;padding:12px 16px;border-radius:12px;max-width:520px}.you .who{display:none}
.chip{background:#fff3dc;color:#33203a}.box{background:#3a2546;border:1px solid #6d5079}.box p{color:#cdb5ca}.go{background:#ffc560;color:#33203a}.busy{background:#ffc560}
th{color:#6f5560;border-bottom:1.5px solid #33203a}td{border-bottom:1px solid #ead9b5}td:nth-child(3){color:#6f5560}.mem svg{color:#a35f00}`,
};

// 3. Script: the chat is set like a play. Names sit in their own column, in each speaker's colour.
const inks = { remy: "#b3341f", kit: "#1c5fb0", nora: "#7a3c9c", otis: "#8a5a00" };
const script = {
  title: "Script",
  fonts: "family=Literata:opsz,wght@7..72,400..700&family=Instrument+Sans:wght@400..700",
  logo: `<svg width="22" height="22" viewBox="0 0 36 36" aria-hidden="true"><path fill="#ff8f6b" d="M3 5h9v26H3z"/><path fill="#fff" d="M16 5h17v6H16zM16 15h17v6H16zM16 25h11v6H16z"/></svg>`,
  face: (id, size, busy) =>
    `<span class="ini${busy ? " now" : ""}" style="--c:${inks[id]};width:${size}px;height:${size}px;font-size:${size * 0.44}px">${name(id)[0]}</span>`,
  css: `body{font-family:"Instrument Sans",sans-serif;background:#fff;color:#1b2b25;grid-template-columns:252px 1fr 372px}strong,h1{font-weight:650;letter-spacing:-.015em}
.ini{flex:none;display:grid;place-items:center;border-radius:50%;background:var(--c);color:#fff;font-weight:650}nav{background:#12463a;color:#fff}nav small,nav time{color:#b4d3c8}nav .on{background:#0b3029}nav .ini{outline:1.5px solid #ffffff55}
main>header{border-bottom:1px solid #d3ded9}.faces{gap:5px}.stop{color:#a92f1c;font-weight:600}
.talk{font-family:Literata,serif;font-size:16.5px;line-height:1.55;gap:20px}.msg{max-width:none}.msg>.ini{display:none}.msg .t{display:block;position:relative;padding-left:104px;max-width:calc(104px + 60ch)}.who{position:absolute;left:0;top:0;width:88px;text-align:right;font:650 15px/1.7 "Instrument Sans",sans-serif;margin:0}
.remy .who{color:${inks.remy}}.kit .who{color:${inks.kit}}.you .t{font-weight:600}.m{font-weight:650;color:${inks.kit}}.you .m:first-of-type{color:${inks.remy}}
.chip{background:#e3eee9;font-family:"Instrument Sans",sans-serif}.box{border:1.5px solid #86a398;margin-left:132px}.box p{color:#4d655b}.go{background:#12463a;color:#fff}.busy{background:${inks.kit}}
aside{background:#e3eee9}aside header{border-bottom:1px solid #bcd0c7}th{color:#476257;border-bottom:1.5px solid #1b2b25}td{border-bottom:1px solid #c6d7cf}td:nth-child(3){color:#476257}.mem svg{color:#12463a}`,
};

for (const [index, direction] of [signal, windows, script].entries()) {
  writeFileSync(join(out, `direction-${index + 1}.html`), page(direction));
}
