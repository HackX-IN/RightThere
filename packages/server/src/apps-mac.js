// Reads and uses the windows of other programs through the accessibility interface of macOS. Run by
// `osascript -l JavaScript`. One request comes in as JSON on standard input, one answer goes out.
// It never moves the mouse or types keys, so it cannot hit a window that the owner did not mean.
ObjC.import("AppKit");
ObjC.import("ApplicationServices");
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

// Asked directly and not through System Events, which answers every property of every part with a
// message of its own: a window of 30 parts took 9 seconds that way, and takes a tenth of one this way.
const MAX_MS = 8_000;
const began = Date.now();

const plain = (value) =>
  ["string", "number", "boolean"].includes(typeof value) ? value : undefined;
function raw(element, attribute) {
  const found = Ref();
  const failed = $.AXUIElementCopyAttributeValue(element, $(attribute), found);
  return failed === 0 ? ObjC.castRefToObject(found[0]) : undefined;
}
const get = (element, attribute) =>
  attempt(() => plain(ObjC.deepUnwrap(raw(element, attribute))), undefined);
const words = (element, attribute) => String(get(element, attribute) ?? "");
function list(element, attribute) {
  const found = raw(element, attribute);
  return attempt(
    () => Array.from({ length: Number(found.count) }, (_, at) => found.objectAtIndex(at)),
    [],
  );
}
function canSet(element, attribute) {
  const can = Ref();
  return $.AXUIElementIsAttributeSettable(element, $(attribute), can) === 0 && Boolean(can[0]);
}

const pathOf = (program) =>
  attempt(() => ObjC.unwrap(program.bundleURL.path), "") ||
  attempt(() => ObjC.unwrap(program.executableURL.path), "") ||
  "";

function windowsOf(pid) {
  const program = $.AXUIElementCreateApplication(pid);
  // A program that hangs must not hold up all the others.
  $.AXUIElementSetMessagingTimeout(program, 2);
  return list(program, "AXWindows");
}

/** A window without a title, as System Settings has for a moment, goes by the name of its program. */
const titleOf = (window, path) =>
  words(window, "AXTitle") ||
  path
    .split("/")
    .pop()
    .replace(/\.app$/, "");

/** With `only`, the windows of that one program. */
function listWindows(only) {
  const found = [];
  // Asking a program that has no window at all can take a second, and most have none. 0: also those
  // that are hidden, minimized or on another desktop.
  const all = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(0, 0))) || [];
  const owners = new Set(all.map(({ kCGWindowOwnerPID }) => kCGWindowOwnerPID));
  const running = $.NSWorkspace.sharedWorkspace.runningApplications;
  for (let at = 0; at < Number(running.count); at++) {
    const program = running.objectAtIndex(at);
    const pid = Number(program.processIdentifier);
    if (only ? pid !== Number(only) : !owners.has(pid)) continue;
    const path = pathOf(program);
    // 2: it can never have a window.
    if (!path || Number(program.activationPolicy) === 2) continue;
    const bundle = attempt(() => ObjC.unwrap(program.bundleIdentifier), "") || "";
    for (const window of windowsOf(pid)) {
      // Tooltips and the like are windows too, and nothing in them can be used.
      if (words(window, "AXRole") !== "AXWindow") continue;
      found.push({ id: String(pid), title: titleOf(window, path), path, bundle });
    }
  }
  return found;
}

const YES = $.NSNumber.numberWithBool(true);
const isChrome = (program) =>
  /^(com\.google\.Chrome|org\.chromium|com\.microsoft\.edgemac|com\.brave|com\.vivaldi|com\.operasoftware|company\.thebrowser)/.test(
    attempt(() => ObjC.unwrap(program.bundleIdentifier), "") || "",
  );

/** The page of a browser comes a moment after it was asked for the first time. */
function readPage(window, id) {
  const program = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(id));
  let found = read(window);
  while (isChrome(program) && !hasPage(found) && Date.now() - began < 4_000) {
    $.NSThread.sleepForTimeInterval(0.3);
    found = read(window);
  }
  return found;
}
const hasPage = ({ parts }) =>
  parts.some(({ kind }, at) => kind === "WebArea" && parts[at + 1]?.ref.startsWith(parts[at].ref));

function findWindow({ window: id, title, allowed }) {
  const program = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(id));
  const path = pathOf(program);
  if (!path) throw new Refused("This window is closed. List the windows again.");
  if (!allowed.includes(path)) {
    throw new Refused("The owner has not allowed the program of this window.");
  }
  // Programs made with Electron, and browsers made from Chrome, show their pages only after this.
  const whole = $.AXUIElementCreateApplication(Number(id));
  $.AXUIElementSetAttributeValue(whole, $("AXManualAccessibility"), YES);
  if (isChrome(program)) $.AXUIElementSetAttributeValue(whole, $("AXEnhancedUserInterface"), YES);
  const same = windowsOf(Number(id)).filter((window) => titleOf(window, path) === title);
  if (same.length === 0) {
    throw new Refused("The title of this window has changed. List the windows again.");
  }
  if (same.length > 1) throw new Refused("Two windows of this program have the same title.");
  return same[0];
}

const isSecret = (part) => words(part, "AXSubrole") === "AXSecureTextField";
const isOff = (part) => get(part, "AXEnabled") === false;
const PRESSED = ["AXButton", "AXCheckBox", "AXRadioButton", "AXMenuButton", "AXPopUpButton"];
// Some programs name a button only by its identifier. One that begins with "_" is made up by the system.
const identifierOf = (part) => {
  if (!PRESSED.includes(words(part, "AXRole"))) return "";
  const identifier = words(part, "AXIdentifier");
  return identifier.startsWith("_") ? "" : identifier;
};
const nameOf = (part) =>
  isSecret(part)
    ? "Password"
    : words(part, "AXTitle") || words(part, "AXDescription") || identifierOf(part);

function read(window) {
  const parts = [];
  let more = false;
  const walk = (parent, place, depth) => {
    for (const [index, part] of list(parent, "AXChildren").entries()) {
      if (parts.length >= MAX_PARTS || Date.now() - began > MAX_MS) {
        more = true;
        return;
      }
      const ref = [...place, index];
      const secret = isSecret(part);
      const value = secret ? undefined : get(part, "AXValue");
      const states = [];
      if (secret) states.push("password");
      if (isOff(part)) states.push("disabled");
      if (get(part, "AXSelected") === true) states.push("selected");
      parts.push({
        ref: ref.join("."),
        depth,
        kind: (words(part, "AXRole") || "AXUnknown").replace(/^AX/, ""),
        name: cut(nameOf(part)),
        value: value === undefined ? null : cut(String(value)),
        states,
      });
      if (!secret) walk(part, ref, depth + 1);
    }
  };
  walk(window, [], 0);
  return { parts, more };
}

function findPart(window, ref, name, alsoDisabled) {
  const isIt = (one) => one && nameOf(one).trim() === name.trim();
  const places = ref.split(".").map(Number);
  const last = places.pop();
  let parent = window;
  for (const index of places) {
    parent = list(parent, "AXChildren")[index];
    if (!parent) throw new Refused("This part is gone. Read the window again.");
  }
  const beside = list(parent, "AXChildren");
  let part = beside[last];
  // A part that came or went before it moves it along. Its own name among its neighbours finds it.
  if (!isIt(part)) {
    const same = name.trim() ? beside.filter(isIt) : [];
    if (same.length !== 1) {
      throw new Refused("This part is gone or has another name now. Read the window again.");
    }
    part = same[0];
  }
  if (!alsoDisabled && isOff(part)) throw new Refused("This part is disabled.");
  return part;
}

/** A point or a size, in points. The system hands them out only in a wrapper, which shows its numbers. */
const pairOf = (part, attribute) => {
  const shown = attempt(() => ObjC.unwrap(raw(part, attribute).description), "");
  const [, first, second] = /(?:x|w):(-?[\d.]+) (?:y|h):(-?[\d.]+)/.exec(shown) ?? [];
  return [Number(first ?? 0), Number(second ?? 0)];
};

/** Where a part is, in points from the top left of the main screen. */
function placeOf(window, pid, part) {
  const [x, y] = pairOf(part, "AXPosition");
  const [width, height] = pairOf(part, "AXSize");
  const [left, top] = pairOf(window, "AXPosition");
  const [wide, high] = pairOf(window, "AXSize");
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

/** The row that a part stands in, for lists such as the one in System Settings. */
function rowOf(part) {
  let one = part;
  for (let up = 0; one && up < 4; up++) {
    if (words(one, "AXRole") === "AXRow") return canSet(one, "AXSelected") ? one : undefined;
    one = raw(one, "AXParent");
  }
  return undefined;
}

function done(failed) {
  if (failed !== 0) throw new Error(`The system answered ${failed}.`);
}

function click(part) {
  const names = Ref();
  const failed = $.AXUIElementCopyActionNames(part, names);
  const actions = failed ? [] : ObjC.deepUnwrap(ObjC.castRefToObject(names[0])) || [];
  const row = actions.includes("AXPress") ? undefined : rowOf(part);
  if (!row && !actions.includes("AXPress")) throw new Refused("This part cannot be clicked.");
  print({ started: true });
  if (row) done($.AXUIElementSetAttributeValue(row, $("AXSelected"), YES));
  else done($.AXUIElementPerformAction(part, $("AXPress")));
}

function fill(part, text) {
  if (isSecret(part)) throw new Refused("Only the owner types passwords.");
  const role = words(part, "AXRole");
  if (!["AXTextField", "AXTextArea", "AXComboBox"].includes(role) || !canSet(part, "AXValue")) {
    throw new Refused("This part does not take text.");
  }
  print({ started: true });
  done($.AXUIElementSetAttributeValue(part, $("AXValue"), $(text)));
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

const isLocked = () =>
  attempt(
    () =>
      ObjC.deepUnwrap(ObjC.castRefToObject($.CGSessionCopyCurrentDictionary()))
        .CGSSessionScreenIsLocked === true,
    false,
  );

// biome-ignore lint/correctness/noUnusedVariables: osascript calls it.
function run() {
  const input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const request = JSON.parse(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(input, 4)));
  try {
    if (!$.AXIsProcessTrusted()) {
      throw new Refused(
        "macOS does not let RightThere see other apps yet. Say so in one sentence and put the button [Allow on this Mac](#allow-mac) on a line of its own, for the owner to press.",
      );
    }
    // The system shows no window of any program then, which looks as if nothing was open.
    if (!["startable", "identify"].includes(request.action) && isLocked()) {
      throw new Refused(
        "This Mac is locked, so no program can be seen or used. Tell the owner that they have to unlock it first, and do not try again.",
      );
    }
    if (request.action === "windows") return print({ windows: listWindows(request.window) });
    if (request.action === "startable") return print({ programs: startable() });
    if (request.action === "identify") return print({ program: identify(request.id) });
    const window = findWindow(request);
    if (request.action === "read") return print(readPage(window, request.window));
    if (request.action === "close") {
      const button = raw(window, "AXCloseButton");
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
