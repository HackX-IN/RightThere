import type { ToolImage, Tools } from "@rightthere/llm";
import { typeOf } from "./files.ts";

const MB = 1024 * 1024;
/** Claude takes 10 MB of base64, which is a third more than the file. */
const MAX_IMAGE_BYTES = 5 * MB;
const MAX_BASE64 = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
/** Claude refuses the whole request for one image with a longer side. */
const MAX_SIDE = 8000;
export const MAX_CALL_IMAGES = 4;
/** Images and files of one reply. Claude takes 100, and above 20 only images of at most 2000 pixels. */
const MAX_REPLY_IMAGES = 20;
const MAX_SMALL_IMAGES = 80;
const SMALL_SIDE = 2000;
/** All images and files of one reply. As base64 it stays under Claude's 32 MB for a request. */
const MAX_REPLY_BYTES = 22 * MB;

/** What a picture block of a tool becomes: the image, or why the bot does not get it. */
export type ReadImage = { image: ToolImage; note: string } | { image?: undefined; note: string };

const left = (why: string): ReadImage => ({ note: `[Image left out: ${why}]` });

/**
 * Checks a picture from a tool. The type and the size come from its own bytes, because the server
 * can claim anything, and one bad picture would make the provider refuse the whole reply.
 */
export function readImage(base64: unknown, number: number): ReadImage {
  if (typeof base64 !== "string") return left("it was broken");
  if (number > MAX_CALL_IMAGES) return left(`only the first ${MAX_CALL_IMAGES} are taken`);
  if (base64.length > MAX_BASE64) return left("it was too large");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return left("it was broken");
  const data = new Uint8Array(Buffer.from(base64, "base64"));
  const type = typeOf(data);
  if (type !== "image/png" && type !== "image/jpeg") return left("it is not a PNG or a JPEG");
  const size = type === "image/png" ? pngSize(data) : jpegSize(data);
  if (!size?.width || !size.height) return left("it was broken");
  if (Math.max(size.width, size.height) > MAX_SIDE) return left("it was too large");
  const kind = type === "image/png" ? "PNG" : "JPEG";
  return {
    image: { type, data },
    // This text is kept with the chat and the image is not, so it has to stay true later.
    note: `[Image ${number}: ${kind}, ${size.width}x${size.height}. Only seen while the reply that got it was written.]`,
  };
}

function pngSize(data: Uint8Array) {
  if (data.length < 24) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** Walks from segment to segment until the one that holds the size. */
function jpegSize(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 2;
  while (at + 9 <= data.length) {
    if (view.getUint8(at) !== 0xff) return undefined;
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) {
      at++;
      continue;
    }
    // C4, C8 and CC lie in the same range and hold something else.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
    }
    const length = view.getUint16(at + 2);
    if (length < 2) return undefined;
    at += 2 + length;
  }
  return undefined;
}

function isSmall({ data }: { data: Uint8Array }): boolean {
  const type = typeOf(data);
  const size =
    type === "image/png" ? pngSize(data) : type === "image/jpeg" ? jpegSize(data) : undefined;
  return !!size && Math.max(size.width, size.height) <= SMALL_SIDE;
}

/** Counts the images of one reply, so that they cannot outgrow what a provider takes. */
export class ImageRoom {
  #count: number;
  #small = true;
  #bytes: number;

  /** `files` go to the model beside the prompt already. */
  constructor(files: { data: Uint8Array }[] = []) {
    this.#count = files.length;
    this.#small = files.every(isSmall);
    this.#bytes = files.reduce((left, { data }) => left - data.byteLength, MAX_REPLY_BYTES);
  }

  take(images: ToolImage[]): ToolImage[] {
    return images.filter((image) => {
      const { data } = image;
      const small = this.#small && isSmall(image);
      const most = small ? MAX_SMALL_IMAGES : MAX_REPLY_IMAGES;
      if (this.#count >= most || data.byteLength > this.#bytes) return false;
      this.#count++;
      this.#small = small;
      this.#bytes -= data.byteLength;
      return true;
    });
  }
}

/**
 * Lets images through only to a model that is known to see them: any other could refuse the whole
 * reply. `canSee` is asked only when there is an image.
 */
export function withImages(
  tools: Tools,
  room: ImageRoom,
  canSee: () => Promise<boolean | undefined>,
): Tools {
  return {
    specs: tools.specs,
    call: async (name, input) => {
      const { images, ...result } = await tools.call(name, input);
      if (!images?.length) return result;
      // Claude refuses an image in a result that is marked as an error.
      if (result.isError) return { ...result, text: `${result.text}\n[The images are left out.]` };
      if (!(await canSee().catch(() => false))) {
        return { ...result, text: `${result.text}\n${UNSEEN}` };
      }
      const kept = room.take(images);
      const missing = images.length - kept.length;
      return {
        ...result,
        text: missing ? `${result.text}\n${NO_ROOM(missing)}` : result.text,
        ...(kept.length > 0 && { images: kept }),
      };
    },
  };
}

export const NO_ROOM = (missing: number) =>
  `[Left out because a reply holds only so many images: ${missing}. You do not see them, so never guess what they show.]`;
export const UNSEEN =
  "[You cannot be shown images from tools here, so you do not see them. Say so if the task needs them, and never guess what they show.]";
