// Reads and uses the windows of other programs through the accessibility interface of macOS. Run by
// `osascript -l JavaScript`. One request comes in as JSON on standard input, one answer goes out.
// It never moves the mouse or types keys, so it cannot hit a window that the owner did not mean.
ObjC.import("Foundation");
ObjC.import("CoreGraphics");

const MAX_PARTS = 700;
const MAX_TEXT = 4000;

const print = (value) => {
  const text = $.NSString.alloc.initWithUTF8String(`${JSON.stringify(value)}\n`);
  $.NSFileHandle.fileHandleWithStandardOutput.writeData(text.dataUsingEncoding(4));
};
const cut = (text) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)} [Cut]` : text);
const attempt = (read, otherwise) => {
  try {
    return read() ?? otherwise;
  } catch {
    return otherwise;
  }
};
class Refused extends Error {}

const system = Application("System Events");
const pathOf = (program) => attempt(() => program.applicationFile().posixPath(), "");

function listWindows() {
  const found = [];
  for (const program of system.applicationProcesses.whose({ backgroundOnly: false })()) {
    const path = pathOf(program);
    if (!path) continue;
    const id = program.unixId();
    const bundle = attempt(() => program.bundleIdentifier(), "");
    for (const window of attempt(() => program.windows(), [])) {
      const title = attempt(() => window.name(), "");
      if (title) found.push({ id: String(id), title, path, bundle });
    }
  }
  return found;
}

function findWindow({ window: id, title, allowed }) {
  const program = attempt(
    () => system.applicationProcesses.whose({ unixId: Number(id) })()[0],
    undefined,
  );
  if (!program) throw new Refused("This window is closed. List the windows again.");
  if (!allowed.includes(pathOf(program))) {
    throw new Refused("The owner has not allowed the program of this window.");
  }
  const same = program.windows().filter((window) => attempt(() => window.name(), "") === title);
  if (same.length === 0) {
    throw new Refused("The title of this window has changed. List the windows again.");
  }
  if (same.length > 1) throw new Refused("Two windows of this program have the same title.");
  return same[0];
}

const isSecret = (part) => attempt(() => part.subrole(), "") === "AXSecureTextField";
const nameOf = (part) =>
  isSecret(part)
    ? "Password"
    : String(
        attempt(() => part.title(), "") ||
          attempt(() => part.description(), "") ||
          attempt(() => part.name(), "") ||
          "",
      );

function read(window) {
  const parts = [];
  let more = false;
  const walk = (parent, place, depth) => {
    attempt(() => parent.uiElements(), []).forEach((part, index) => {
      if (parts.length >= MAX_PARTS) {
        more = true;
        return;
      }
      const ref = [...place, index];
      const secret = isSecret(part);
      const value = secret ? null : attempt(() => part.value(), null);
      const states = [];
      if (secret) states.push("password");
      if (!attempt(() => part.enabled(), true)) states.push("disabled");
      if (attempt(() => part.selected(), false)) states.push("selected");
      parts.push({
        ref: ref.join("."),
        depth,
        kind: attempt(() => part.role(), "AXUnknown").replace(/^AX/, ""),
        name: cut(nameOf(part)),
        value: value === null ? null : cut(String(value)),
        states,
      });
      if (!secret) walk(part, ref, depth + 1);
    });
  };
  walk(window, [], 0);
  return { parts, more };
}

function findPart(window, ref, name, alsoDisabled) {
  let part = window;
  for (const index of ref.split(".")) {
    part = attempt(() => part.uiElements()[Number(index)], undefined);
    if (!part) throw new Refused("This part is gone. Read the window again.");
  }
  if (nameOf(part).trim() !== name.trim()) {
    throw new Refused("This part has another name now. Read the window again.");
  }
  if (!alsoDisabled && !attempt(() => part.enabled(), true)) {
    throw new Refused("This part is disabled.");
  }
  return part;
}

/** Where a part is, in points from the top left of the main screen. */
function placeOf(window, pid, part) {
  const [x, y] = attempt(() => part.position(), [0, 0]);
  const [width, height] = attempt(() => part.size(), [0, 0]);
  const [left, top] = window.position();
  const [wide, high] = window.size();
  const from = [Math.max(x, left), Math.max(y, top)];
  const to = [Math.min(x + width, left + wide), Math.min(y + height, top + high)];
  const bounds = [...from, to[0] - from[0], to[1] - from[1]];
  if (bounds[2] < 1 || bounds[3] < 1) {
    throw new Refused(
      "This part is out of sight. The owner may have to scroll or open a menu first.",
    );
  }
  const at = [from[0] + bounds[2] / 2, from[1] + bounds[3] / 2];
  // 1: on the screen. 16: without the desktop. The topmost comes first. Layer 0 has the usual windows.
  const all = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17, 0))) || [];
  const over = all.find(({ kCGWindowLayer, kCGWindowAlpha, kCGWindowBounds: its }) => {
    if (kCGWindowLayer !== 0 || kCGWindowAlpha === 0) return false;
    const across = at[0] >= its.X && at[0] < its.X + its.Width;
    return across && at[1] >= its.Y && at[1] < its.Y + its.Height;
  });
  if (over?.kCGWindowOwnerPID !== pid) {
    throw new Refused(
      "This part is not in sight now. Ask the owner to bring the window to the front.",
    );
  }
  return bounds;
}

function click(part) {
  const press = attempt(() => part.actions(), []).find(
    (action) => attempt(() => action.name(), "") === "AXPress",
  );
  if (!press) throw new Refused("This part cannot be clicked.");
  print({ started: true });
  press.perform();
}

function fill(part, text) {
  if (isSecret(part)) throw new Refused("Only the owner types passwords.");
  const role = attempt(() => part.role(), "");
  if (!["AXTextField", "AXTextArea", "AXComboBox"].includes(role)) {
    throw new Refused("This part does not take text.");
  }
  print({ started: true });
  part.value = text;
}

// What is in the Applications folders, so that a program can be opened by its own name.
function startable() {
  const files = $.NSFileManager.defaultManager;
  return ["/Applications", "/System/Applications"].flatMap((folder) =>
    ObjC.deepUnwrap(files.contentsOfDirectoryAtPathError(folder, null) || [])
      .filter((file) => file.endsWith(".app"))
      .map((file) => ({ name: file.slice(0, -4), id: `${folder}/${file}` })),
  );
}

// The bundle id is inside the app, so it stays when the app is copied and renamed.
function identify(path) {
  const bundle = $.NSBundle.bundleWithPath(path);
  return { path, bundle: attempt(() => ObjC.unwrap(bundle.bundleIdentifier), "") };
}

// biome-ignore lint/correctness/noUnusedVariables: osascript calls it.
function run() {
  const input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const request = JSON.parse(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(input, 4)));
  try {
    if (!system.uiElementsEnabled()) {
      throw new Refused(
        "macOS does not let RightThere see other apps yet. The owner can allow it in System Settings, Privacy & Security, Accessibility.",
      );
    }
    if (request.action === "windows") return print({ windows: listWindows() });
    if (request.action === "startable") return print({ programs: startable() });
    if (request.action === "identify") return print({ program: identify(request.id) });
    const window = findWindow(request);
    if (request.action === "read") return print(read(window));
    if (request.action === "close") {
      const button = window.buttons
        .whose({ subrole: "AXCloseButton" })()
        .find((one) => attempt(() => one.enabled(), true));
      if (!button) throw new Refused("This window cannot be closed from here.");
      click(button);
      return print({ done: true });
    }
    if (request.action === "place") {
      const part = findPart(window, request.ref, request.name, true);
      return print({ bounds: placeOf(window, Number(request.window), part) });
    }
    const part = findPart(window, request.ref, request.name);
    if (request.action === "click") click(part);
    else if (request.action === "fill") fill(part, request.text);
    else throw new Error("There is no such action.");
    print({ done: true });
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    print({ refused: error.message });
  }
}
