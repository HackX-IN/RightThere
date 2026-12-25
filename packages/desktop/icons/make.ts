/** Draws every size of the app icon from the one SVG: `node packages/desktop/icons/make.ts`. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchBrowser } from "../../server/src/chrome.ts";

const here = import.meta.dirname;
const icon = readFileSync(join(here, "../../web/public/icon.svg"), "utf8");
// macOS colours this one itself, so it is only a shape.
const shape = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 6 24 20"><mask id="eyes"><path fill="#fff" d="M0 0h32v32H0z"/><ellipse cx="12.6" cy="17.5" rx="1.9" ry="2.4"/><ellipse cx="19.4" cy="17.5" rx="1.9" ry="2.4"/></mask><path mask="url(#eyes)" d="M7 22v-4a9 9 0 0 1 18 0v4z"/><path d="M5 22.5h22" stroke="#000" stroke-width="2.6" stroke-linecap="round"/></svg>`;
const browser = await launchBrowser({ headless: true });

async function draw(svg: string, size: number, padding = 0): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const inner = size - 2 * padding;
  await page.setContent(
    `<style>*{margin:0}svg{display:block;width:${inner}px;height:${inner}px;padding:${padding}px}</style>${svg}`,
  );
  const image = await page.screenshot({ omitBackground: true });
  await page.close();
  return image;
}
const save = (name: string, data: Buffer) => writeFileSync(join(here, name), data);

// macOS leaves a margin around the tile of an app.
save("icon.png", await draw(icon, 1024, 100));
save("tray.png", await draw(icon, 16));
save("tray@2x.png", await draw(icon, 32));
save("trayTemplate.png", await draw(shape, 18));
save("trayTemplate@2x.png", await draw(shape, 36));

const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = await Promise.all(sizes.map((size) => draw(icon, size)));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let at = header.length;
for (const [index, image] of images.entries()) {
  const entry = 6 + 16 * index;
  const size = sizes[index] ?? 0;
  header.writeUInt8(size % 256, entry);
  header.writeUInt8(size % 256, entry + 1);
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(image.length, entry + 8);
  header.writeUInt32LE(at, entry + 12);
  at += image.length;
}
save("icon.ico", Buffer.concat([header, ...images]));

// The Mac's own container. The names are Apple's, the second one of a size is for sharp screens.
const kinds: [string, number][] = [
  ["icp4", 16],
  ["icp5", 32],
  ["ic11", 32],
  ["ic12", 64],
  ["ic07", 128],
  ["ic08", 256],
  ["ic13", 256],
  ["ic09", 512],
  ["ic14", 512],
  ["ic10", 1024],
];
const chunk = (name: string, data: Buffer) => {
  const head = Buffer.alloc(8, name, "latin1");
  head.writeUInt32BE(8 + data.length, 4);
  return Buffer.concat([head, data]);
};
const chunks: Buffer[] = [];
for (const [name, size] of kinds) {
  chunks.push(chunk(name, await draw(icon, size, (size * 100) / 1024)));
}
save("icon.icns", chunk("icns", Buffer.concat(chunks)));
await browser.close();
