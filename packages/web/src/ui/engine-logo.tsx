import { Server } from "lucide-react";
import { AppLogo } from "./app-logo.tsx";

export function EngineLogo({ engine, className }: { engine: string; className?: string }) {
  const id = engine === "codex" ? "openai" : engine;
  return <AppLogo id={id} fallback={Server} {...(className && { className })} />;
}
