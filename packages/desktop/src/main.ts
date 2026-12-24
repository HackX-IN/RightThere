import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  app,
  BrowserWindow,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  net,
  safeStorage,
  session,
  shell,
} from "electron";
import { z } from "zod";
import {
  accessKey,
  type Current,
  isTrusted,
  opensInBrowser,
  remoteInput,
  savedRemote,
} from "./connection.ts";
import { LocalServer, ServerError } from "./local-server.ts";

const windowAction = z.enum(["close", "minimize", "maximize"]);
const CHECK_TIMEOUT_MS = 10_000;

let window: BrowserWindow | undefined;
let current: Current | undefined;
let quitting = false;
const server = new LocalServer(() => void afterCrash());

if (app.requestSingleInstanceLock()) {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (event) => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    void server.stop().finally(() => app.quit());
  });
  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      if (opensInBrowser(url)) void shell.openExternal(url);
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
  if (process.platform !== "darwin") Menu.setApplicationMenu(null);
  const allowed = (permission: string) => permission === "clipboard-sanitized-write";
  session.defaultSession.setPermissionRequestHandler((contents, permission, answer) =>
    answer(contents === window?.webContents && allowed(permission)),
  );
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => allowed(permission));

  handle("connection", ({ kind, origin, key }) => ({ kind, origin, key }));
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
  handle("use-this-computer", async () => {
    await rm(remoteFile(), { force: true });
    setImmediate(() => void openLocal());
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
  handle("window", (_from, input) => {
    const action = windowAction.parse(input);
    if (action === "close") window?.close();
    else if (action === "minimize") window?.minimize();
    else if (window?.isMaximized()) window.unmaximize();
    else window?.maximize();
    return null;
  });

  const remote = await loadRemote();
  if (remote) await open(remote);
  else await openLocal();
}

function handle(
  channel: string,
  answer: (from: Current, input: unknown) => unknown | Promise<unknown>,
): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, input: unknown) => {
    const frame = event.senderFrame;
    const sender = {
      isMainFrame: frame !== null && frame === window?.webContents.mainFrame,
      origin: frame?.origin ?? "",
    };
    if (!isTrusted(sender, current)) throw new Error("Not allowed.");
    return answer(current, input);
  });
}

async function openLocal(): Promise<void> {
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

function createWindow(): BrowserWindow {
  const created = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 380,
    minHeight: 480,
    show: false,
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
  created.once("ready-to-show", () => created.show());
  created.once("closed", () => {
    window = undefined;
  });
  return created;
}

async function afterCrash(): Promise<void> {
  if (quitting) return;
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
