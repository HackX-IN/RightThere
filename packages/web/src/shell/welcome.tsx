import type { ReactNode } from "react";
import clouds from "../assets/clouds.jpg";
import { WindowStrip } from "./window-buttons.tsx";

/** The first thing an owner sees: one card above a sea of clouds. The photo is named in NOTICE. */
export function Welcome({ children }: { children: ReactNode }) {
  return (
    <main className="relative h-full overflow-hidden bg-[#8a8d99] dark:bg-[#33363f]">
      <img
        src={clouds}
        alt=""
        className="absolute inset-0 size-full animate-photo object-cover object-bottom"
      />
      <div className="absolute inset-0 dark:bg-black/45" />
      <WindowStrip />
      <div className="relative grid h-full place-items-center overflow-y-auto p-6 pt-14">
        {children}
      </div>
    </main>
  );
}
