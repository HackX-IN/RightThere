// Runs before the first paint, so the page never flashes the wrong theme.
{
  const root = document.documentElement;
  const light = matchMedia("(prefers-color-scheme: light)");
  const apply = () => {
    const saved = localStorage.getItem("theme");
    const system = light.matches ? "light" : "dark";
    root.dataset.theme = saved === "light" || saved === "dark" ? saved : system;
    root.toggleAttribute("data-still", localStorage.getItem("motion") === "off");
  };
  apply();
  light.addEventListener("change", apply);
  addEventListener("preferences", apply);
  if (window.desktop) root.dataset.desktop = window.desktop.platform;
  if (window.desktop && location.search === "?talk") root.dataset.talk = "";
  if (navigator.platform.startsWith("Mac")) root.dataset.os = "mac";
}
