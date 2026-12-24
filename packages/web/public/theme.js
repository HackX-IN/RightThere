// Runs before the first paint, so the page never flashes the wrong theme.
{
  const saved = localStorage.getItem("theme");
  const system = matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  const root = document.documentElement;
  root.dataset.theme = saved === "light" || saved === "dark" ? saved : system;
  if (navigator.platform.startsWith("Mac")) root.dataset.os = "mac";
}
