import type { Style } from "@dicebear/core";

/** Drawn avatars by DiceBear, made on this computer. The licence of each style is in NOTICE. */
const STYLES = {
  "fun-emoji": { name: "Emoji", load: () => import("@dicebear/fun-emoji") },
  thumbs: { name: "Thumbs", load: () => import("@dicebear/thumbs") },
  "big-smile": { name: "Smiles", load: () => import("@dicebear/big-smile") },
  adventurer: { name: "Adventurers", load: () => import("@dicebear/adventurer") },
  lorelei: { name: "Ink", load: () => import("@dicebear/lorelei") },
  notionists: { name: "Sketch", load: () => import("@dicebear/notionists") },
  "open-peeps": { name: "Peeps", load: () => import("@dicebear/open-peeps") },
  "pixel-art": { name: "Pixels", load: () => import("@dicebear/pixel-art") },
};

export type ArtStyle = keyof typeof STYLES;
export const ART_STYLES = Object.entries(STYLES).map(([id, { name }]) => ({
  id: id as ArtStyle,
  name,
}));

export interface Art {
  style: ArtStyle;
  seed: string;
}

export function readArt(style: string | undefined, seed: string | undefined): Art | undefined {
  if (!style || !Object.hasOwn(STYLES, style) || !/^[a-z0-9]{1,16}$/.test(seed ?? "")) return;
  return { style: style as ArtStyle, seed: seed as string };
}

export const randomSeed = () => Math.random().toString(36).slice(2, 10) || "a";

const drawn = new Map<string, string>();

export const drawnArt = ({ style, seed }: Art) => drawn.get(`${style}:${seed}`);

/** An address for an image. As an image, a drawing can run nothing and load nothing. */
export async function drawArt({ style, seed }: Art): Promise<string> {
  const [{ createAvatar }, module] = await Promise.all([
    import("@dicebear/core"),
    STYLES[style].load(),
  ]);
  const uri = createAvatar(module as unknown as Style<object>, { seed }).toDataUri();
  drawn.set(`${style}:${seed}`, uri);
  return uri;
}
