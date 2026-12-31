import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { BotAvatar, initialOf, type Look, readLook } from "../bots/avatar.tsx";
import { preference } from "../lib/preferences.ts";
import type { Notice } from "./compose.ts";

const SIZE = 192;
const faces = new Map<string, Promise<string | undefined>>();

/** The bot's face as a picture for the system, which cannot draw our own. */
export function facePicture(bot: Notice["bot"]): Promise<string | undefined> {
  if (!bot) return Promise.resolve(undefined);
  const look = readLook(bot);
  const plain = preference("avatars") === "plain" && initialOf(look.name);
  const key = `${plain || look.kind}:${look.color}`;
  const known = faces.get(key);
  if (known) return known;
  const made = draw(look).catch(() => undefined);
  faces.set(key, made);
  return made;
}

async function draw(look: Look): Promise<string | undefined> {
  const holder = document.createElement("div");
  const root = createRoot(holder);
  flushSync(() => root.render(<BotAvatar look={look} size={32} />));
  const svg = holder.querySelector("svg");
  if (!svg) return;
  svg.setAttribute("width", String(SIZE));
  svg.setAttribute("height", String(SIZE));
  svg.style.setProperty("--peek", look.color);
  // The page's own rules do not reach a picture, and they are what hides the closed eyes.
  svg.querySelector(".peeker-shut")?.remove();
  const text = new XMLSerializer().serializeToString(svg);
  root.unmount();

  const image = new Image(SIZE, SIZE);
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const pen = canvas.getContext("2d");
  if (!pen) return;
  // The system shows it on a light or a dark card, so it brings its own ground.
  pen.beginPath();
  pen.roundRect(0, 0, SIZE, SIZE, 44);
  pen.clip();
  pen.fillStyle = "#ffffff";
  pen.fillRect(0, 0, SIZE, SIZE);
  pen.globalAlpha = 0.28;
  pen.fillStyle = look.color;
  pen.fillRect(0, 0, SIZE, SIZE);
  pen.globalAlpha = 1;
  const inset = SIZE * 0.12;
  pen.drawImage(image, inset, inset * 1.3, SIZE - inset * 2, SIZE - inset * 2);
  return canvas.toDataURL("image/png");
}
