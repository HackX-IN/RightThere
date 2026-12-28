import { FileText, Image, Table2 } from "lucide-react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import type { Bot } from "../lib/api.ts";
import { MAX_FILES } from "./attachments.ts";

const CARDS = [Image, FileText, Table2];

/** The top of the message box while files are held over the window. Its bots come up to look. */
export function DropZone({
  open,
  bots,
  held,
  room,
}: {
  open: boolean;
  bots: Bot[];
  /** How many files are being dragged. Some systems say so only once they are dropped. */
  held: number;
  /** How many more one message can hold. */
  room: number;
}) {
  const [bot] = bots;
  const many = held > 1 ? `${held} files` : "files";
  const title =
    room === 0
      ? "This message is full"
      : `Drop ${held === 1 ? "it" : many} here for ${bots.length === 1 ? bot?.name : "your bots"}`;
  const about =
    room === 0
      ? "Send it first, or take a file out."
      : held > room
        ? `Only the first ${room} will fit.`
        : `Photos, PDFs, Word, Excel and text. Up to ${MAX_FILES} in one message.`;
  return (
    <>
      {open ? (
        <span aria-hidden="true" className="absolute end-9 bottom-full z-10 flex">
          {bots.slice(0, 3).map((one) => (
            <BotAvatar key={one.id} look={readLook(one.avatar, one.id)} size={72} />
          ))}
        </span>
      ) : null}
      <div role="status" data-open={open} className="drop-zone col-span-full">
        <div className="min-h-0 overflow-hidden">
          {open ? (
            <div
              data-full={room === 0}
              className="drop-area mb-2 flex flex-col items-center gap-1 rounded-[14px] px-4 pt-5 pb-4 text-center"
            >
              <span aria-hidden="true" className="drop-cards">
                {CARDS.map((Icon, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: always the same three.
                  <span key={index}>
                    <Icon strokeWidth={1.75} />
                  </span>
                ))}
              </span>
              <span className="mt-2 text-body-lg font-medium text-ink">{title}</span>
              <span className="text-body-sm text-ink-secondary">{about}</span>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
