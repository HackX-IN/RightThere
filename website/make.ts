// Writes the website into website/dist as plain files: `node website/make.ts`.
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { COMPOSIO_APPS } from "../packages/server/src/app-catalog.ts";

const here = import.meta.dirname;
const root = join(here, "..");
const out = join(here, "dist");
const REPO = "https://github.com/HackX-IN/RightThere";
const SITE = "https://hackx-in.github.io/RightThere";
const STORE = "https://apps.microsoft.com/detail/9NLXNXJZN283";
const { version } = JSON.parse(
  readFileSync(join(root, "packages/desktop/package.json"), "utf8"),
) as { version: string };

const read = (path: string) => readFileSync(join(here, path), "utf8");
const safe = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The bots, the service marks and the icons are the app's own, drawn here by its components.
const require = createRequire(join(root, "packages/web/package.json"));
const load = (name: string) => import(pathToFileURL(require.resolve(name)).href);
const { createServer } = await load("vite");
// The app's Vite settings read files from the web package's folder.
process.chdir(join(root, "packages/web"));
const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: "custom",
  logLevel: "error",
});
const { BotAvatar } = await vite.ssrLoadModule("/src/bots/avatar.tsx");
const { AppLogo } = await vite.ssrLoadModule("/src/ui/app-logo.tsx");
const react = await load("react");
const server = await load("react-dom/server");
const icons = await load("lucide-react");
const createElement = react.createElement ?? react.default.createElement;
const render = server.renderToStaticMarkup ?? server.default.renderToStaticMarkup;

const BOTS: Record<string, [kind: string, color: string]> = {
  scout: ["fox", "#ff8534"],
  quill: ["bunny", "#ff5f9e"],
  tempo: ["chick", "#f7bb32"],
  byte: ["robot", "#3d8bff"],
  sage: ["sprout", "#55c75c"],
  tally: ["bear", "#19c2a5"],
};
let drawn = 0;
/** Each drawing comes out with the same gradient ids, so each gets its own. */
const peeker = (name: string) => {
  drawn += 1;
  const own = `${name}${drawn}`;
  const look = BOTS[name];
  if (!look) throw new Error(`No bot named ${name}`);
  const art: string = render(
    createElement(BotAvatar, { look: { kind: look[0], color: look[1] }, size: 68 }),
  );
  return art.replace(/_R_\w*?_/g, (id) => `${own}${id}`);
};
/** The picture of `name` for phones, as tall as its file is. */
const phone = (name: string) => {
  const [file = "", height = ""] = name.split(":");
  const source = (media: string, theme: string) =>
    `<source media="(max-width: 480px)${media}" srcset="assets/${file}-${theme}.webp" width="390" height="${height}">`;
  return source(" and (prefers-color-scheme: dark)", "dark") + source("", "light");
};
/** A picture of the app that is light or dark as the visitor's system is. Sizes are half the file's. */
const shot = (name: string, width: string, height: string, alt: string, small = "") =>
  `<picture>${small && phone(small)}<source media="(prefers-color-scheme: dark)" srcset="assets/${name}-dark.webp"><img src="assets/${name}-light.webp" width="${width}" height="${height}" loading="lazy" alt="${alt}"></picture>`;
// The systems' marks, for the download buttons. Simple Icons has no Windows one: four squares do.
const marks = await load("simple-icons");
const siApple = marks.siApple ?? marks.default.siApple;
const PLATFORMS: Record<string, string> = {
  apple: siApple.path,
  windows: "M0 0h11.4v11.4H0zM12.6 0H24v11.4H12.6zM0 12.6h11.4V24H0zM12.6 12.6H24V24H12.6z",
};
/** Only the mark: the app's own box around it is styled by classes that the site does not have. */
const logo = (id: string): string => {
  const path = PLATFORMS[id];
  if (path) {
    return `<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${path}"/></svg>`;
  }
  const svg = render(createElement(AppLogo, { id })).replace(/^<span[^>]*>|<\/span>$/g, "");
  return svg.includes('class="')
    ? svg.replace('class="', 'class="icon ')
    : svg.replace("<svg", '<svg class="icon"');
};
const icon = (name: string): string => {
  const Icon = icons[name];
  if (!Icon) throw new Error(`No icon named ${name}`);
  return render(createElement(Icon, { className: "icon", strokeWidth: 1.75, "aria-hidden": true }));
};

const apps = COMPOSIO_APPS.map(
  (app) =>
    `<li class="card app"><span class="tile">${logo(app.logo)}</span><h3>${safe(app.name)}</h3><p>${safe(app.about)}</p></li>`,
).join("\n");

/** The parts of CHANGELOG.md that it uses: versions, paragraphs, lists, bold and code. */
function changelog() {
  const inline = (text: string) =>
    safe(text)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`(.+?)`/g, "<code>$1</code>");
  const source = readFileSync(join(root, "CHANGELOG.md"), "utf8");
  const versions = source.split(/^## /m).slice(1);
  return versions
    .map((part) => {
      const [title = "", ...rest] = part.split(/\r?\n/);
      const blocks = rest.join("\n").trim().split(/\n\n+/);
      const body = blocks.map((block) => {
        if (!block.startsWith("- ")) return `<p>${inline(block.replace(/\n/g, " "))}</p>`;
        const items = block.slice(2).split(/\n- /);
        return `<ul>${items.map((item) => `<li>${inline(item.replace(/\n\s+/g, " "))}</li>`).join("")}</ul>`;
      });
      return `<article><h2>${inline(title)}</h2>${body.join("")}</article>`;
    })
    .join("\n");
}

const pages = [
  { file: "index", title: "RightThere: your own AI teammates, on your computer" },
  { file: "download", title: "Download RightThere" },
  { file: "docs", title: "RightThere docs" },
  { file: "integrations", title: "Apps your bots can use · RightThere" },
  { file: "compare", title: "RightThere and other personal agents" },
  { file: "changelog", title: "Changelog · RightThere" },
  { file: "privacy", title: "Privacy · RightThere" },
];
const DESCRIPTION =
  "A free, open-source AI teammate for macOS and Windows. Bots that chat, remember, work in your apps and ask before they send, delete or publish anything.";

const nav = (current: string) =>
  ["download", "docs", "integrations", "changelog"]
    .map(
      (file) =>
        `<a href="${file}.html"${file === current ? ' aria-current="page"' : ""}>${file[0]?.toUpperCase()}${file.slice(1)}</a>`,
    )
    .join("");

const layout = (file: string, title: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${DESCRIPTION}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${DESCRIPTION}">
<meta property="og:image" content="${SITE}/assets/share.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="peeker.css">
<link rel="stylesheet" href="style.css">
<script src="site.js" defer></script>
</head>
<body class="page-${file}">
<a class="skip" href="#main">Skip to content</a>
<header class="wrap">
  <a class="brand" href="index.html"><img src="icon.svg" alt="" width="34" height="34">RightThere</a>
  <nav aria-label="Main">${nav(file)}</nav>
  <div class="actions">
    <a class="button small" href="${REPO}" aria-label="GitHub">${logo("github")}<span>GitHub</span></a>
    <a class="button small primary" href="download.html" aria-label="Download">${icon("Download")}<span>Download</span></a>
  </div>
</header>
<main id="main" class="wrap">
${body}
</main>
<footer class="wrap">
  <div>
    <a class="brand" href="index.html"><img src="icon.svg" alt="" width="28" height="28">RightThere</a>
    <p>I'm there, for anything.</p>
    <p>Free and open source, Apache-2.0.</p>
  </div>
  <div><h2>Product</h2><a href="download.html">Download</a><a href="integrations.html">Integrations</a><a href="compare.html">Compare</a><a href="changelog.html">Changelog</a></div>
  <div><h2>Resources</h2><a href="docs.html">Docs</a><a href="docs.html#self-host">Host it yourself</a><a href="${REPO}">Source code</a></div>
  <div><h2>Trust</h2><a href="privacy.html">Privacy</a><a href="${REPO}/blob/main/SECURITY.md">Report a problem</a><a href="${REPO}/blob/main/LICENSE">Licence</a></div>
</footer>
</body>
</html>
`;

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "fonts"), { recursive: true });
for (const { file, title } of pages) {
  const body = read(`pages/${file}.html`)
    .replace(/\{\{peeker:(\w+)\}\}/g, (_, name: string) => peeker(name))
    .replace(/\{\{icon:(\w+)\}\}/g, (_, name: string) => icon(name))
    .replace(/\{\{logo:(\w+)\}\}/g, (_, id: string) => logo(id))
    .replace(
      /\{\{shot:([\w-]+) (\d+)x(\d+)(?: small=([\w-]+:\d+))? ([^}]+)\}\}/g,
      (_, name: string, width: string, height: string, small: string | undefined, alt: string) =>
        shot(name, width, height, alt, small),
    )
    .replaceAll("{{apps}}", () => apps)
    .replaceAll("{{changelog}}", changelog)
    // The installers themselves, so a click downloads. The release of this version must exist.
    .replaceAll(
      "{{windows}}",
      `${REPO}/releases/download/v{{version}}/RightThere-{{version}}-setup.exe`,
    )
    .replaceAll(
      "{{mac}}",
      `${REPO}/releases/download/v{{version}}/RightThere-{{version}}-arm64.dmg`,
    )
    .replaceAll("{{store}}", STORE)
    .replaceAll("{{version}}", version)
    .replaceAll("{{repo}}", REPO);
  writeFileSync(join(out, `${file}.html`), layout(file, title, body));
}
for (const file of ["style.css", "site.js"]) cpSync(join(here, file), join(out, file));
cpSync(join(here, "assets"), join(out, "assets"), { recursive: true });
cpSync(join(root, "packages/desktop/icons/icon.svg"), join(out, "icon.svg"));
cpSync(join(root, "packages/web/src/peeker.css"), join(out, "peeker.css"));
for (const [family, name] of [
  ["geist", "geist"],
  ["geist-mono", "geist-mono"],
]) {
  const folder = dirname(require.resolve(`@fontsource-variable/${family}/package.json`));
  cpSync(join(folder, `files/${name}-latin-wght-normal.woff2`), join(out, `fonts/${name}.woff2`));
}
cpSync(join(root, "packages/web/public/licenses/geist.txt"), join(out, "fonts/geist.txt"));
// Browsers keep files for a while. An address that changes with the content never mixes an old style
// with a new page.
const dated = (text: string) =>
  text.replace(
    /(["(])((?:assets\/|fonts\/)?[\w-]+\.(?:css|js|webp|mp4|svg|woff2))(?=[")])/g,
    (_, before: string, file: string) => {
      const hash = createHash("sha256").update(readFileSync(join(out, file)));
      return `${before}${file}?v=${hash.digest("hex").slice(0, 10)}`;
    },
  );
// The style first: its own address depends on the fonts that it names.
for (const file of ["style.css", ...pages.map((page) => `${page.file}.html`)]) {
  writeFileSync(join(out, file), dated(readFileSync(join(out, file), "utf8")));
}
await vite.close();
console.log(`Wrote ${pages.length} pages to ${out}`);
