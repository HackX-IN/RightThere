import { afterEach, expect, it } from "vitest";
import { launchBrowser } from "../../server/src/chrome.ts";
import { continueWithGoogle } from "../../server/src/meeting-account.ts";

type Browser = Awaited<ReturnType<typeof launchBrowser>>;
type BrowserContext = Awaited<ReturnType<Browser["newContext"]>>;

const LOGIN = "https://app.clickup.com/login";
const isIn = (url: URL) =>
  url.host === "app.clickup.com" && !/^\/(login|signup|onboarding)/.test(url.pathname);

let done = async () => {};
afterEach(() => done());

/** ClickUp's sign-in and Google's window, as far as a bot has to do with them. Nothing is real. */
async function pages(after: string, chooser: string): Promise<BrowserContext> {
  const browser = await launchBrowser({ headless: true });
  done = () => browser.close();
  const context = await browser.newContext();
  const html = (body: string) => ({ contentType: "text/html", body });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/login") {
      return route.fulfill(
        html(`<iframe src="https://accounts.google.com/gsi/button"></iframe>
          <script>addEventListener("message", () => { location = "${after}" })</script>`),
      );
    }
    if (url.pathname === "/gsi/button") {
      return route.fulfill(
        html(`<div role="button" onclick="window.open('https://accounts.google.com/gsi/select')">Continue with Google</div>
          <script>addEventListener("message", (e) => top.postMessage(e.data, "*"))</script>`),
      );
    }
    if (url.pathname === "/gsi/select") return route.fulfill(html(chooser));
    return route.fulfill(html("Inside"));
  });
  return context;
}

const CHOOSER = `<div data-identifier="other@example.com" onclick="document.body.textContent = 'Wrong'">Other</div>
  <div data-identifier="sam.bot@example.com" onclick="agree()">Sam</div>
  <script>
    function agree() {
      document.body.innerHTML = "<button>Continue</button>";
      document.querySelector("button").onclick = () => {
        opener.postMessage("in", "*");
        close();
      };
    }
  </script>`;

it("a bot signs in to another app with the Google account it already has", async () => {
  const context = await pages("/123/home", CHOOSER);
  expect(await continueWithGoogle(context, LOGIN, isIn, "sam.bot@example.com", 5_000)).toBe(true);
});

it("an app that wants a new account made is left to the owner", async () => {
  const context = await pages("/signup", CHOOSER);
  expect(await continueWithGoogle(context, LOGIN, isIn, "sam.bot@example.com", 5_000)).toBe(false);
});
