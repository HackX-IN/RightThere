import { Phone } from "lucide-react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { BotAvatar } from "../bots/avatar.tsx";
import { Button } from "../ui/button.tsx";
import "../styles.css";
import { CallClient } from "./call-client.ts";
import { CallStage } from "./call-stage.tsx";

/** What Telegram signed about who opened this page. Taken out of the address at once. */
const signed = new URLSearchParams(location.hash.slice(1)).get("tgWebAppData") ?? "";
history.replaceState(null, "", location.pathname);

function CallPage() {
  const [call, setCall] = useState<CallClient | null>(null);
  if (call) return <CallStage call={call} />;
  return (
    <main className="grid h-full place-items-center p-6 text-center">
      <div className="flex max-w-xs flex-col items-center">
        <BotAvatar look={{ kind: "fox", color: "#19c2a5" }} size={112} />
        <h1 className="mt-5 text-heading1 font-semibold">Ready when you are</h1>
        <p className="mt-2 text-body text-ink-secondary">
          {signed
            ? "You talk with the bot you last wrote with. Your voice goes to your own RightThere."
            : "Open this page from your bot at Telegram, with /call."}
        </p>
        {signed ? (
          <Button
            size="lg"
            className="mt-6"
            onClick={() => {
              // Browsers allow sound and the microphone only after a tap.
              const next = new CallClient(async () => ({ telegram: signed }));
              setCall(next);
              void next.start();
            }}
          >
            <Phone /> Start the call
          </Button>
        ) : null}
      </div>
    </main>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<CallPage />);
