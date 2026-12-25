import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";
import { accessKey, queryClient } from "./lib/api.ts";
import { desktop } from "./lib/desktop.ts";
import { Crash } from "./shell/crash.tsx";
import "./styles.css";
import { TooltipProvider } from "./ui/tooltip.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("The page has no root element.");
if (desktop) accessKey.set((await desktop.connection()).key);
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delay={400}>
        <Crash>
          <App />
        </Crash>
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
