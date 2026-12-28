// The pages work without this: it adds copying, the app search and the docs' current section.
for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    await navigator.clipboard.writeText(button.dataset.copy);
    const label = button.querySelector("span");
    const before = label.textContent;
    label.textContent = "Copied";
    setTimeout(() => {
      label.textContent = before;
    }, 1500);
  });
}

// The file downloads and the page stays: go to the steps that open it.
document.querySelector("[data-mac]")?.addEventListener("click", () => {
  setTimeout(() => {
    location.hash = "macos";
  }, 300);
});

const search = document.querySelector("[data-search]");
search?.addEventListener("input", () => {
  const words = search.value.trim().toLowerCase();
  let found = 0;
  for (const app of document.querySelectorAll(".app")) {
    app.hidden = !app.textContent.toLowerCase().includes(words);
    if (!app.hidden) found += 1;
  }
  document.querySelector("[data-none]").hidden = found > 0;
});

const links = [...document.querySelectorAll(".docs aside a")];
if (links.length) {
  const mark = () => {
    const current =
      links.findLast(
        (link) => document.querySelector(link.hash).getBoundingClientRect().top < 120,
      ) ?? links[0];
    for (const link of links) link.toggleAttribute("aria-current", link === current);
  };
  addEventListener("scroll", mark, { passive: true });
  mark();
}

const header = document.querySelector("header");
const stick = () => header.classList.toggle("stuck", scrollY > 8);
addEventListener("scroll", stick, { passive: true });
stick();

if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  // Parts below the fold rise in as they are reached. Without this script they are simply there.
  const seen = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        seen.unobserve(target);
        target.classList.add("shown");
        // Then it lets go, so that the hover movement is not held back by the delay.
        setTimeout(() => target.classList.remove("reveal", "shown"), 900);
      }
    },
    { rootMargin: "0px 0px -8% 0px" },
  );
  for (const part of document.querySelectorAll(
    "section:not(.hero) > h2, .card, .ticks li, .split > .window, .faq details, .rows li",
  )) {
    if (part.getBoundingClientRect().top < innerHeight) continue;
    const place = [...part.parentElement.children].indexOf(part);
    part.style.setProperty("--delay", `${(place % 4) * 50}ms`);
    part.classList.add("reveal");
    seen.observe(part);
  }

  // The bots look at the pointer and blink, as they do in the app.
  const bots = [...document.querySelectorAll(".card .peeker")];
  if (bots.length) {
    let frame = 0;
    addEventListener(
      "pointermove",
      (event) => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          for (const bot of bots) {
            const box = bot.getBoundingClientRect();
            const x = event.clientX - box.left - box.width / 2;
            const y = event.clientY - box.top - box.height / 2;
            const reach = 2 / Math.max(Math.hypot(x, y), 60);
            bot.style.setProperty("--gaze-x", `${x * reach}px`);
            bot.style.setProperty("--gaze-y", `${y * reach}px`);
          }
        });
      },
      { passive: true },
    );
    setInterval(() => {
      if (document.hidden) return;
      const eyes = bots[Math.floor(Math.random() * bots.length)].querySelector(".peeker-open");
      eyes.animate(
        [{ transform: "none" }, { transform: "scaleY(0.08)" }, { transform: "none" }],
        250,
      );
    }, 1800);
  }
}
