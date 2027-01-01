import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  globalShortcut,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  nativeTheme,
  net,
  powerSaveBlocker,
  safeStorage,
  screen,
  session,
  shell,
  systemPreferences,
  Tray,
} from "electron";
import { z } from "zod";
import { Choices, changedChoices, HIDDEN } from "./choices.ts";
import {
  accessKey,
  type Current,
  isTrusted,
  opensInBrowser,
  remoteInput,
  savedRemote,
} from "./connection.ts";
import { dueLine } from "./due.ts";
import { GuideOverlay } from "./guide.ts";
import { handleInstaller } from "./installer.ts";
import { LocalServer, ServerError } from "./local-server.ts";
import { macAccess, macAccessAsk } from "./mac-access.ts";
import { Restarts } from "./restarts.ts";
import { TalkWindow, talkChange } from "./talk.ts";
import { Updates } from "./updates.ts";

const windowAction = z.enum(["close", "minimize", "maximize", "show"]);
const PERMISSIONS = ["clipboard-sanitized-write", "notifications", "media"];
const CHECK_TIMEOUT_MS = 10_000;

let window: BrowserWindow | undefined;
let current: Current | undefined;
let quitting = false;
let tray: Tray | undefined;
/** Running as the package from the Microsoft Store. */
const fromStore = process.windowsStore === true;
const choices = new Choices(app, fromStore);
/** Started by the computer itself, not by the owner. */
const startedHidden = process.argv.includes(HIDDEN) && choices.read().background;
let awake: number | undefined;
/** While a bot is in a meeting the computer must not fall asleep. The screen still may. */
function stayAwake(on: boolean): void {
  if (on) awake ??= powerSaveBlocker.start("prevent-app-suspension");
  else if (awake !== undefined) {
    powerSaveBlocker.stop(awake);
    awake = undefined;
  }
}
const guide = new GuideOverlay({
  platform: process.platform,
  create: (options) => new BrowserWindow(options),
  // Windows says places in real pixels, over monitors that may each have a scale of their own.
  toDip: (box) => (process.platform === "win32" ? screen.screenToDipRect(null, box) : box),
  screenAt: (box) => screen.getDisplayMatching(box).bounds,
  onEscape: (pressed) => {
    // Not when something else has the key: the box then goes by itself.
    if (!globalShortcut.register("Escape", pressed)) return () => {};
    return () => globalShortcut.unregister("Escape");
  },
});
const talk = new TalkWindow({
  platform: process.platform,
  create: (options) => new BrowserWindow(options),
  preload: join(import.meta.dirname, "preload.cjs"),
  room: () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea,
  onKeys: (keys, pressed) => {
    if (!globalShortcut.register(keys, pressed)) return undefined;
    return () => globalShortcut.unregister(keys);
  },
});
const server = new LocalServer(
  () => void afterCrash(),
  stayAwake,
  (request) => guide.show(request),
);

// Windows shows notifications and groups windows by this. The installer gives the shortcut the same.
// A Store package brings its own, and another one would break its notifications.
if (process.platform === "win32" && !fromStore) {
  app.setAppUserModelId("com.squirrel.rightthere.RightThere");
}

const installing =
  process.platform === "win32" &&
  handleInstaller(process.argv[1], process.execPath, () => choices.save({ login: false }));
if (!installing && app.requestSingleInstanceLock()) {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.show();
    window?.focus();
  });
  // macOS: a click in the Dock.
  app.on("activate", () => window?.show());
  app.on("window-all-closed", () => app.quit());
  let asking = false;
  app.on("before-quit", (event) => {
    if (quitting) return;
    event.preventDefault();
    if (asking) return;
    asking = true;
    void mayQuit()
      .catch(() => true)
      .then((yes) => {
        asking = false;
        if (!yes) return;
        quitting = true;
        guide.hide();
        talk.close();
        void server.stop().finally(() => app.quit());
      });
  });
  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      if (opensInBrowser(url)) shell.openExternal(url).catch(() => {});
      return { action: "deny" };
    });
    // Both cover the frames in the page too.
    const stay = (event: Electron.Event<{ url: string }>) => {
      if (URL.parse(event.url)?.origin !== current?.origin) event.preventDefault();
    };
    contents.on("will-frame-navigate", stay);
    contents.on("will-redirect", stay);
  });
  // A rejection here has already been shown to the owner.
  void app.whenReady().then(start);
} else {
  app.quit();
}

async function start(): Promise<void> {
  if (process.platform !== "darwin") {
    Menu.setApplicationMenu(null);
    // macOS keeps its own icon in the dock and tints the one in the menu bar itself.
    nativeTheme.on("updated", () => {
      window?.setIcon(themed("icon"));
      tray?.setImage(themed("tray"));
    });
  } else {
    // Electron's own menu offers developer tools and links to Electron's website.
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: "appMenu" },
        { role: "editMenu" },
        {
          label: "View",
          submenu: [
            { label: "Actual Size", accelerator: "Cmd+0", click: () => zoomTo(() => 1) },
            { label: "Zoom In", accelerator: "Cmd+Plus", click: () => zoomTo((now) => now + 0.1) },
            { label: "Zoom Out", accelerator: "Cmd+-", click: () => zoomTo((now) => now - 0.1) },
            { type: "separator" },
            { role: "togglefullscreen" },
          ],
        },
        { role: "windowMenu" },
      ]),
    );
  }
  // Only our own page gets these, never a frame with something a bot made. The camera is for
  // the photo that the owner takes for a message.
  const own = (address: string) => current && URL.parse(address)?.origin === current.origin;
  session.defaultSession.setPermissionRequestHandler((contents, permission, answer, details) => {
    // The handler below decides what "display-capture" gives: sound, never the screen.
    const allowed = PERMISSIONS.includes(permission) || permission === "display-capture";
    const types = "mediaTypes" in details ? (details.mediaTypes ?? []) : [];
    // The talk window needs the microphone and nothing else.
    const isTalk = contents === talk.contents && permission === "media" && types.join() === "audio";
    const main = (contents === window?.webContents || isTalk) && details.isMainFrame;
    if (!(allowed && main && own(details.requestingUrl))) return answer(false);
    void allowedByMac(permission, types).then(answer, () => answer(false));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, origin) => {
    return Boolean(PERMISSIONS.includes(permission) && own(origin));
  });

  // For listening along to a meeting. The picture is our own page, never the screen: only the sound
  // of the computer is wanted, and it does not come without one.
  session.defaultSession.setDisplayMediaRequestHandler((request, answer) => {
    const main = window?.webContents.mainFrame;
    const allowed =
      main && request.frame === main && own(request.securityOrigin) && request.userGesture;
    // An empty answer refuses.
    answer(allowed && request.audioRequested ? { video: main, audio: "loopback" } : {});
  });

  handle("connection", ({ kind, origin, key }) => ({ kind, origin, key }), true);
  handle(
    "talk-window",
    (_from, input) => {
      talk.change(talkChange.parse(input));
      return null;
    },
    true,
  );
  handle("use-server", async (from, input) => {
    // Another server's page must not be able to send the owner somewhere else.
    if (from.kind !== "local") return "Go back to this computer first.";
    const parsed = remoteInput.safeParse(input);
    if (!parsed.success) return "Enter an https address and the full access key.";
    const next: Current = { kind: "remote", origin: parsed.data.address, key: parsed.data.key };
    const problem = await checkServer(next);
    if (problem) return problem;
    try {
      await saveRemote(next);
    } catch {
      return "This computer could not store the key safely.";
    }
    // After this answer has reached the page.
    setImmediate(() => void server.stop().then(() => open(next)));
    return null;
  });
  let switching = false;
  handle("use-this-computer", async () => {
    if (switching) return null;
    switching = true;
    await rm(remoteFile(), { force: true });
    setImmediate(() => {
      openLocal()
        .catch(() => app.quit())
        .finally(() => {
          switching = false;
        });
    });
    return null;
  });
  handle("save-key", async (from, input) => {
    const parsed = accessKey.safeParse(input);
    if (from.kind !== "remote" || !parsed.success) return null;
    current = { ...from, key: parsed.data };
    await saveRemote(current);
    return null;
  });

  // Windows has no round buttons of its own, so the page draws them and asks for the action here.
  handle(
    "window",
    (_from, input) => {
      const action = windowAction.parse(input);
      if (action === "close") window?.close();
      else if (action === "show") {
        if (window?.isMinimized()) window.restore();
        window?.show();
        window?.focus();
      } else if (action === "minimize") window?.minimize();
      else if (window?.isMaximized()) window.unmaximize();
      else window?.maximize();
      return null;
    },
    true,
  );

  const updates = new Updates({
    file: join(app.getPath("userData"), "updates.json"),
    version: app.getVersion(),
    // The Store updates its own apps.
    enabled: () => !fromStore && choices.read().updates,
  });
  // Looked at every hour, for an app that runs for days. It asks GitHub once a day at most.
  setInterval(() => void updates.check(), 60 * 60 * 1000).unref();
  void updates.check();
  handle("update", async (_from, input) => {
    const newer = await updates.check();
    // The page cannot name an address: only the release page found here is opened.
    const address = input === "open" ? updates.page() : null;
    if (address) shell.openExternal(address).catch(() => {});
    return { version: app.getVersion(), newer };
  });

  handle("mac-access", (_from, input) =>
    macAccess(
      {
        platform: process.platform,
        status: (kind) => systemPreferences.getMediaAccessStatus(kind),
        isTrusted: (ask) => systemPreferences.isTrustedAccessibilityClient(ask),
        askMicrophone: () => systemPreferences.askForMediaAccess("microphone"),
        askScreen: () =>
          desktopCapturer.getSources({
            types: ["screen"],
            thumbnailSize: { width: 1, height: 1 },
          }),
        openPane: (pane) =>
          void shell.openExternal(
            `x-apple.systempreferences:com.apple.preference.security?${pane}`,
          ),
      },
      macAccessAsk.parse(input),
    ),
  );

  // Only for this computer: a server has folders of its own.
  handle("choose-folder", async () => {
    if (!window || (await loadRemote())) return null;
    const picked = await dialog.showOpenDialog(window, { properties: ["openDirectory"] });
    return picked.filePaths[0] ?? null;
  });

  handle("choices", (_from, input) => {
    if (input !== undefined) choices.save(changedChoices.parse(input));
    showTray();
    talk.use(choices.read().talk, current?.origin);
    const { zoom, ...rest } = choices.read();
    window?.webContents.setZoomFactor(zoom);
    // Without it the page offers no check for new versions.
    return { zoom, ...rest, talkTaken: talk.isTaken, ...(fromStore && { updates: undefined }) };
  });
  showTray();

  const remote = await loadRemote();
  if (remote) await open(remote);
  else await openLocal();
}

/**
 * The Mac's window buttons keep their size when the page is zoomed, so below the smallest size in
 * Settings the page would run under them.
 */
function zoomTo(next: (now: number) => number): void {
  const page = window?.webContents;
  page?.setZoomFactor(Math.min(2, Math.max(0.9, next(page.getZoomFactor()))));
}

function handle(
  channel: string,
  answer: (from: Current, input: unknown) => unknown | Promise<unknown>,
  /** Also for the talk window, whose page needs only a few of them. */
  forTalk = false,
): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, input: unknown) => {
    const frame = event.senderFrame;
    const sender = {
      isMainFrame:
        frame !== null &&
        (frame === window?.webContents.mainFrame ||
          (forTalk && frame === talk.contents?.mainFrame)),
      origin: frame?.origin ?? "",
    };
    if (!isTrusted(sender, current)) throw new Error("Not allowed.");
    return answer(current, input);
  });
}

/** Starting the server takes a moment, so the window says so from the first instant. */
async function showSplash(): Promise<void> {
  if (current || startedHidden) return;
  window ??= createWindow();
  const hash = process.platform === "darwin" ? "mac" : "";
  await window.loadFile(join(import.meta.dirname, "splash.html"), { hash }).catch(() => {});
}

async function openLocal(): Promise<void> {
  // Not waited for, so that the server starts at the same time.
  void showSplash();
  try {
    await open({ kind: "local", ...(await server.start()) });
  } catch (error) {
    if (!(error instanceof ServerError)) throw error;
    if (await ask(error.message, "Try again", "Quit")) await openLocal();
    else app.quit();
  }
}

async function open(next: Current): Promise<void> {
  current = next;
  window ??= createWindow();
  try {
    await window.loadURL(next.origin);
    talk.use(choices.read().talk, next.origin);
  } catch {
    // Closing the window while it loads also ends here.
    if (quitting || !window || current !== next) return;
    window.show();
    if (next.kind === "local") {
      if (await ask("RightThere did not answer.", "Try again", "Quit")) return open(next);
      return app.quit();
    }
    const host = new URL(next.origin).host;
    if (await ask(`Can't reach your server, ${host}.`, "Try again", "Use this computer")) {
      return open(next);
    }
    // The saved server stays, so it is tried again the next time.
    await openLocal();
  }
}

/** The icon that suits the computer's theme. */
const themed = (name: "icon" | "tray") =>
  join(
    import.meta.dirname,
    "../icons",
    `${name}${nativeTheme.shouldUseDarkColors ? "" : "-light"}.png`,
  );

function createWindow(): BrowserWindow {
  const created = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 380,
    minHeight: 480,
    show: false,
    icon: themed("icon"),
    backgroundColor: "#171717",
    title: "RightThere",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "hidden",
    trafficLightPosition: { x: 16, y: 24 },
    webPreferences: {
      preload: join(import.meta.dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  // A page's rules cannot stop WebRTC here, so bot-made HTML could send data out through it.
  created.webContents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  created.once("ready-to-show", () => {
    if (!startedHidden) created.show();
  });
  created.webContents.on("did-finish-load", () =>
    created.webContents.setZoomFactor(choices.read().zoom),
  );
  // Nothing else brings a page back whose process is gone, and the window would stay empty.
  const reloads = new Restarts();
  created.webContents.on("render-process-gone", (_event, { reason }) => {
    if (quitting || reason === "clean-exit") return;
    const reopen = () => {
      if (!quitting && !created.isDestroyed() && current) void open(current);
    };
    const delay = reloads.next();
    if (delay !== undefined) return void setTimeout(reopen, delay);
    void ask("The window of RightThere keeps stopping.", "Try again", "Quit").then((again) =>
      again ? reopen() : app.quit(),
    );
  });
  created.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    // The bots keep working. The icon in the tray, or menu bar, brings the window back.
    if (choices.read().background) created.hide();
    // The window stays until quitting is certain, so that the owner can still say no.
    else app.quit();
  });
  created.once("closed", () => {
    window = undefined;
  });
  return created;
}

/** Quitting ends the schedules, so one that is due within a day is said first. */
async function mayQuit(): Promise<boolean> {
  const due = await server.due();
  if (!due) return true;
  const options = {
    type: "question" as const,
    message: dueLine(due, Date.now()),
    detail: "Schedules run only while RightThere is open.",
    buttons: ["Keep running", "Quit anyway"],
    defaultId: 0,
    cancelId: 0,
  };
  const { response } = window?.isVisible()
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options);
  return response === 1;
}

/** The way back to a hidden window. */
function showTray(): void {
  if (!choices.read().background) {
    tray?.destroy();
    tray = undefined;
    return;
  }
  if (tray) return;
  tray = new Tray(
    process.platform === "darwin"
      ? join(import.meta.dirname, "../icons/trayTemplate.png")
      : themed("tray"),
  );
  tray.setToolTip("RightThere");
  const show = () => {
    window?.show();
    window?.focus();
  };
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open RightThere", click: show },
      ...(process.platform === "darwin" ? macTrayItems(show) : []),
      { type: "separator" },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
  if (process.platform !== "darwin") tray.on("click", show);
}

/** What the icon in the menu bar of a Mac offers besides opening and quitting. */
function macTrayItems(show: () => void): MenuItemConstructorOptions[] {
  // The page's own shortcuts, so that this needs no second way into it.
  const press = (keyCode: string, ...extra: "shift"[]) => {
    show();
    for (const type of ["keyDown", "keyUp"] as const) {
      window?.webContents.sendInputEvent({ type, keyCode, modifiers: ["meta", ...extra] });
    }
  };
  const privacy = (label: string, pane: string) => ({
    label,
    click: () =>
      void shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${pane}`),
  });
  return [
    { label: "New Chat", click: () => press("O", "shift") },
    { label: "Search…", click: () => press("K") },
    { label: "Activity", click: () => press("A", "shift") },
    { label: "Settings…", click: () => press(",") },
    { type: "separator" },
    {
      label: "Permissions",
      submenu: [
        privacy("Microphone…", "Privacy_Microphone"),
        privacy("Camera…", "Privacy_Camera"),
        privacy("Screen and System Audio…", "Privacy_ScreenCapture"),
        privacy("Accessibility…", "Privacy_Accessibility"),
        privacy("Automation…", "Privacy_Automation"),
        {
          label: "Notifications…",
          click: () =>
            void shell.openExternal(
              "x-apple.systempreferences:com.apple.Notifications-Settings.extension",
            ),
        },
      ],
    },
  ];
}

/** Asks macOS for the microphone or camera, which shows its question the first time. */
async function allowedByMac(permission: string, types: string[]): Promise<boolean> {
  if (process.platform !== "darwin" || permission !== "media") return true;
  for (const type of types) {
    const kind = type === "video" ? "camera" : "microphone";
    if (!(await systemPreferences.askForMediaAccess(kind))) return false;
  }
  return true;
}

const restarts = new Restarts();

async function afterCrash(): Promise<void> {
  if (quitting) return;
  // Schedules and Telegram must go on while nobody looks at this computer.
  const delay = restarts.next();
  if (delay !== undefined) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (!quitting) await openLocal();
    return;
  }
  if (await ask("RightThere stopped unexpectedly. Your chats are saved.", "Start again", "Quit")) {
    await openLocal();
  } else app.quit();
}

async function ask(message: string, yes: string, no: string): Promise<boolean> {
  const options = {
    type: "warning",
    message,
    buttons: [yes, no],
    defaultId: 0,
    cancelId: 1,
  } as const;
  const { response } = window
    ? await dialog.showMessageBox(window, { ...options, buttons: [...options.buttons] })
    : await dialog.showMessageBox({ ...options, buttons: [...options.buttons] });
  return response === 0;
}

/** Makes sure the address is a RightThere server that takes this key, before anything changes. */
async function checkServer({ origin, key }: Current): Promise<string | null> {
  try {
    const response = await net.fetch(`${origin}/rpc/bots/list`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: "{}",
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    if (response.status === 401) return "The server does not accept this key.";
    if (!response.ok) return "This address does not answer like a RightThere server.";
    return null;
  } catch {
    return "Can't reach this server.";
  }
}

function remoteFile(): string {
  return join(app.getPath("userData"), "server.json");
}

async function saveRemote({ origin, key }: Current): Promise<void> {
  const encrypted = await safeStorage.encryptStringAsync(key);
  const file = remoteFile();
  await mkdir(app.getPath("userData"), { recursive: true });
  await writeFile(`${file}.new`, JSON.stringify({ origin, key: encrypted.toString("base64") }), {
    mode: 0o600,
  });
  await rename(`${file}.new`, file);
}

async function loadRemote(): Promise<Current | null> {
  try {
    const saved = savedRemote.parse(JSON.parse(await readFile(remoteFile(), "utf8")));
    const { result } = await safeStorage.decryptStringAsync(Buffer.from(saved.key, "base64"));
    return { kind: "remote", origin: saved.origin, key: accessKey.parse(result) };
  } catch {
    // No server saved, or one that can no longer be read. The bots on this computer still work.
    return null;
  }
}
