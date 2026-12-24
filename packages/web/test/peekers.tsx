/**
 * Every Peeker in every mood and size, to check the drawings:
 * `pnpm --filter @rightthere/web peekers`, then open /test/peekers.html on the preview server.
 */
import { createRoot } from "react-dom/client";
import { BotAvatar, COLORS, KINDS, type Mood } from "../src/bots/avatar.tsx";
import "../src/styles.css";

const MOODS: Mood[] = ["idle", "thinking", "writing", "sad", "asleep"];
const colorAt = (index: number) => COLORS[index % COLORS.length] ?? "#19c2a5";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <main className="grid h-dvh grid-cols-5 content-start gap-x-6 gap-y-5 bg-background p-6">
      {KINDS.map((kind, index) => (
        <div key={kind} className="flex items-end gap-2">
          <BotAvatar look={{ kind, color: colorAt(index) }} size={120} />
          <BotAvatar look={{ kind, color: colorAt(index) }} size={40} />
          <BotAvatar look={{ kind, color: colorAt(index) }} size={22} />
        </div>
      ))}
      {MOODS.map((mood, index) => (
        <div key={mood} className="text-body-sm text-muted-foreground">
          <BotAvatar
            look={{ kind: KINDS[index * 2] ?? "bear", color: colorAt(index) }}
            size={140}
            mood={mood}
          />
          <p className="mt-2">{mood}</p>
        </div>
      ))}
    </main>,
  );
}
