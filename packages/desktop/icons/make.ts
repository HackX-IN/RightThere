/** Draws every size of the app icon from the SVGs beside this file: `node packages/desktop/icons/make.ts`. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchBrowser } from "../../server/src/chrome.ts";

const here = import.meta.dirname;
// Orange is the app's icon: it shows on a light taskbar and a dark one. The cream one is for the
// window and the tray when the computer is in its light theme.
const icon = readFileSync(join(here, "icon.svg"), "utf8");
const light = readFileSync(join(here, "icon-light.svg"), "utf8");
// macOS colours this one itself, so it is only a shape: the mascot with its eyes cut out.
const shape = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="120 30 470 470"><mask id="eyes"><path fill="#fff" d="M0 0h600v600H0z"/><ellipse cx="238" cy="211" rx="68" ry="77"/><ellipse cx="393" cy="267" rx="68" ry="77"/></mask><path mask="url(#eyes)" d="M130 586C133 505 149 385 174 273C160 253 155 232 158 211C165 164 206 129 250 126C257 119 264 114 272 110C267 100 262 87 259 72C267 84 276 90 288 90C281 76 282 56 302 39C298 62 315 83 343 86C438 97 513 176 548 279C567 335 580 367 586 393V586Z"/><ellipse cx="250" cy="221" rx="36" ry="42"/><ellipse cx="406" cy="277" rx="36" ry="42"/></svg>`;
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

// What the Microsoft Store package shows.
save("msix/StoreLogo.png", await draw(icon, 50));
save("msix/Square44x44Logo.png", await draw(icon, 44));
save("msix/Square150x150Logo.png", await draw(icon, 150, 20));

// macOS leaves a margin around the tile of an app.
save("icon.png", await draw(icon, 1024, 100));
save("tray.png", await draw(icon, 16));
save("tray@2x.png", await draw(icon, 32));
save("icon-light.png", await draw(light, 1024, 100));
save("tray-light.png", await draw(light, 16));
save("tray-light@2x.png", await draw(light, 32));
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
