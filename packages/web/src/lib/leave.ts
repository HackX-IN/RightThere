const LEAVE_MS = 130;

const isStill = () =>
  document.documentElement.dataset.still !== undefined ||
  matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A `ref` for what covers the page. React takes a closed dialog away at once, so its element stays
 * a moment longer on its own and fades out. Nothing in it can be reached any more.
 */
export function leave(node: HTMLElement | null) {
  if (!node) return;
  return () => {
    // Closed by its own library, which has already shown it leaving.
    if (isStill() || node.hasAttribute("data-closed")) return;
    const parent = node.parentElement;
    const scrolled = [...node.querySelectorAll("*")]
      .filter(({ scrollTop }) => scrollTop > 0)
      .map((element) => ({ element, top: element.scrollTop }));
    queueMicrotask(() => {
      // Still in use: only the ref has changed.
      if (node.isConnected) return;
      node.inert = true;
      node.ariaHidden = "true";
      node.dataset.leaving = "";
      (parent?.isConnected ? parent : document.body).append(node);
      for (const { element, top } of scrolled) element.scrollTop = top;
      const last = node.dataset.slot?.endsWith("overlay")
        ? { opacity: 0 }
        : { opacity: 0, scale: "0.98" };
      node
        .animate([{}, last], { duration: LEAVE_MS, easing: "ease-out", fill: "forwards" })
        .finished.catch(() => {})
        .finally(() => node.remove());
    });
  };
}
