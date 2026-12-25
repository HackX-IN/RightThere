/**
 * Lets idle bots blink, one at a time. An endless CSS animation keeps the screen being drawn between
 * two blinks, and with many bots in the list that alone kept a sixth of a processor core busy.
 */
function blink(): void {
  if (document.hidden || !document.hasFocus()) return;
  if (document.documentElement.hasAttribute("data-still")) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const seen = [...document.querySelectorAll('.peeker[data-mood="idle"] .peeker-open')].filter(
    (eyes) => {
      const { top, bottom, height } = eyes.getBoundingClientRect();
      return height > 0 && bottom > 0 && top < innerHeight;
    },
  );
  seen[Math.floor(Math.random() * seen.length)]?.animate(
    [{ transform: "none" }, { transform: "scaleY(0.08)" }, { transform: "none" }],
    250,
  );
}

if (typeof document !== "undefined") setInterval(blink, 2000);
