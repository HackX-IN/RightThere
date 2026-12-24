import { useState } from "react";

/** A width the owner sets by dragging an edge or with the arrow keys. Kept between visits. */
export function useWidth(name: string, initial: number, min: number, max: number, edge: 1 | -1) {
  const clamp = (value: number) => Math.min(max, Math.max(min, value));
  const [width, setWidth] = useState(() => clamp(Number(localStorage.getItem(name)) || initial));
  const save = (value: number) => {
    setWidth(clamp(value));
    localStorage.setItem(name, String(clamp(value)));
  };
  const handle = {
    role: "separator",
    "aria-orientation": "vertical" as const,
    "aria-valuenow": width,
    "aria-valuemin": min,
    "aria-valuemax": max,
    tabIndex: 0,
    onPointerDown(event: React.PointerEvent<HTMLElement>) {
      event.preventDefault();
      const from = event.clientX;
      const target = event.currentTarget;
      target.setPointerCapture(event.pointerId);
      const move = (next: PointerEvent) => save(width + (next.clientX - from) * edge);
      target.addEventListener("pointermove", move);
      const stop = () => target.removeEventListener("pointermove", move);
      target.addEventListener("lostpointercapture", stop, { once: true });
    },
    onDoubleClick: () => save(initial),
    onKeyDown(event: React.KeyboardEvent) {
      if (event.key === "ArrowLeft") save(width - 16 * edge);
      if (event.key === "ArrowRight") save(width + 16 * edge);
    },
  };
  return { width, handle };
}
