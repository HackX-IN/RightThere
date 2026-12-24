// Runs before the first paint, so the page never flashes the wrong theme.
{
  const root = document.documentElement;
  const light = matchMedia("(prefers-color-scheme: light)");
  const apply = () => {
    const saved = localStorage.getItem("theme");
    const system = light.matches ? "light" : "dark";
    root.dataset.theme = saved === "light" || saved === "dark" ? saved : system;
  };
  apply();
  light.addEventListener("change", apply);
  if (navigator.platform.startsWith("Mac")) root.dataset.os = "mac";
}
