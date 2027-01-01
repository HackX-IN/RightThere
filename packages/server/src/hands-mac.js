// Uses one window with the mouse and the keyboard, takes pictures of it, and notices the owner's own
// hands. Run by `osascript -l JavaScript`, once with "watch" and once without. It stays open while a
// bot may act: one request on each line of standard input, one answer on each line of standard output.
// Pictures go out as text and are never written anywhere.
ObjC.import("AppKit");
ObjC.import("ApplicationServices");
ObjC.import("Carbon");
ObjC.import("unistd");

const print = (value) => {
  const text = $.NSString.alloc.initWithUTF8String(`${JSON.stringify(value)}\n`);
  $.NSFileHandle.fileHandleWithStandardOutput.writeData(text.dataUsingEncoding(4));
};
const attempt = (read, otherwise) => {
  try {
    return read() ?? otherwise;
  } catch {
    return otherwise;
  }
};
class Refused extends Error {}
class Taken extends Error {}

// ---- The owner's hands ----

// The state of the hardware itself. What a program sends does not count there. Only how often
// something happened is read, never which key it was, except for Esc.
const HARDWARE = 1;
const MOVED = 5;
const OTHERS = [1, 3, 6, 7, 10, 12, 22, 25, 27];
const ESCAPE = 53;
const NUDGE = 3;
const count = (kind) => Number($.CGEventSourceCounterForEventType(HARDWARE, kind));
const counts = () => ({ moved: count(MOVED), others: OTHERS.map(count).join() });
const touched = (before, now) =>
  before.others !== now.others || now.moved - before.moved >= NUDGE || now.moved < before.moved;

function watch() {
  let before = counts();
  let since = Date.now();
  let escaping = false;
  print({ ready: true });
  // Without RightThere this program belongs to the system, and has nobody to tell.
  while ($.getppid() !== 1) {
    delay(0.01);
    const now = counts();
    const pressed = Boolean($.CGEventSourceKeyState(HARDWARE, ESCAPE));
    if (pressed && !escaping) print({ touch: "escape", late: 10 });
    else if (touched(before, now)) print({ touch: "input", late: 10 });
    else if (Date.now() - since < 500) continue;
    escaping = pressed;
    before = now;
    since = Date.now();
  }
}

let armed;
const check = () => {
  if (!armed || touched(armed, counts())) {
    armed = undefined;
    throw new Taken();
  }
};

// ---- One window ----

const system = Application("System Events");
const pathOf = (program) => attempt(() => program.applicationFile().posixPath(), "");

function permissions() {
  if (!$.AXIsProcessTrusted()) {
    throw new Refused(
      "macOS does not let RightThere control other apps yet. Say so in one sentence and put the button [Allow on this Mac](#allow-mac) on a line of its own, for the owner to press.",
    );
  }
  if (!$.CGPreflightScreenCaptureAccess()) {
    throw new Refused(
      "macOS does not let RightThere see windows yet. Say so in one sentence and put the button [Allow on this Mac](#allow-mac) on a line of its own, for the owner to press. RightThere may have to be opened again after that.",
    );
  }
}

/** The window as the accessibility interface has it, and as the screen has it. */
function target({ window: id, title, allowed }) {
  permissions();
  const pid = Number(id);
  const program = attempt(() => system.applicationProcesses.whose({ unixId: pid })()[0], undefined);
  if (!program) throw new Refused("This window is closed.");
  if (!allowed.includes(pathOf(program))) {
    throw new Refused("The owner has not allowed the program of this window.");
  }
  const windows = program.windows();
  const named = windows.filter((one) => attempt(() => one.name(), "") === title);
  // A title changes as its program is used. With one window there is no doubt which one it is.
  const own = windows.filter((one) => attempt(() => one.subrole(), "") === "AXStandardWindow");
  const found = named.length === 1 ? named : own;
  if (found.length !== 1) throw new Refused("This window cannot be told from the others now.");
  const [x, y] = found[0].position();
  const [width, height] = found[0].size();
  const bounds = [x, y, width, height];
  const same = (one) => {
    const { X, Y, Width, Height } = one.kCGWindowBounds;
    return [X, Y, Width, Height].every((side, at) => Math.abs(side - bounds[at]) <= 1);
  };
  // 1: on the screen. 16: without the desktop. The topmost comes first.
  const all = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17, 0))) || [];
  const shown = all.filter((one) => one.kCGWindowOwnerPID === pid);
  const main = shown.find((one) => one.kCGWindowLayer === 0 && same(one));
  if (!main) throw new Refused("This window is not on the screen now.");
  return { program, part: found[0], pid, bounds, number: main.kCGWindowNumber, all };
}

function bringToFront({ program }) {
  for (let i = 0; i < 12 && !program.frontmost(); i++) {
    check();
    program.frontmost = true;
    delay(0.04);
  }
  if (!program.frontmost()) throw new Refused("This window could not be brought to the front.");
}

const isSecret = (part) => attempt(() => part.subrole(), "") === "AXSecureTextField";

/** Every part whose place is known, the outer ones first. */
function walk(part, visit, left = { parts: 1500 }) {
  for (const child of attempt(() => part.uiElements(), [])) {
    if (left.parts-- <= 0) return;
    const place = attempt(() => [...child.position(), ...child.size()], undefined);
    if (place) visit(child, place);
    walk(child, visit, left);
  }
}

const inside = ([x, y, width, height], at, to) =>
  at >= x && to >= y && at < x + width && to < y + height;

function capture(found, { region, maxSide, maxPixels }) {
  const { bounds, number } = found;
  const task = $.NSTask.alloc.init;
  task.launchPath = "/usr/sbin/screencapture";
  // -l: this window alone, whatever lies over it. The picture comes back through a pipe.
  task.arguments = ["-x", "-o", `-l${number}`, "-t", "png", "/dev/stdout"];
  const pipe = $.NSPipe.pipe;
  task.standardOutput = pipe;
  task.launch;
  const data = pipe.fileHandleForReading.readDataToEndOfFile;
  const whole = $.NSBitmapImageRep.imageRepWithData(data);
  if (whole.isNil()) throw new Refused("macOS gave no picture of this window.");
  const wide = Number(whole.pixelsWide);
  const high = Number(whole.pixelsHigh);
  // On a Retina screen a point has two pixels. Places are counted in points, as macOS counts them.
  const dense = wide / bounds[2];
  const secret = [];
  walk(found.part, (part, place) => {
    if (isSecret(part)) secret.push(place);
  });
  const draw = ([x, y, width, height], toWide, toHigh) => {
    const rep =
      $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(
        null,
        ...[toWide, toHigh, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0],
      );
    $.NSGraphicsContext.saveGraphicsState;
    $.NSGraphicsContext.currentContext = $.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep);
    // Measured from the bottom here, and from the top everywhere else.
    const from = $.NSMakeRect(
      x * dense,
      high - (y + height) * dense,
      width * dense,
      height * dense,
    );
    const to = $.NSMakeRect(0, 0, toWide, toHigh);
    whole.size = $.NSMakeSize(wide, high);
    whole.drawInRectFromRectOperationFractionRespectFlippedHints(to, from, 1, 1, false, $());
    $.NSColor.blackColor.set;
    const scale = toWide / width;
    for (const [left, top, w, h] of secret) {
      const down = top - bounds[1] - y + h;
      $.NSRectFill(
        $.NSMakeRect((left - bounds[0] - x) * scale, toHigh - down * scale, w * scale, h * scale),
      );
    }
    $.NSGraphicsContext.restoreGraphicsState;
    return rep;
  };
  const full = [0, 0, bounds[2], bounds[3]];
  const small = draw(full, 48, 32);
  let look = "";
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 48; x++) {
      const color = small.colorAtXY(x, y);
      const bright =
        color.redComponent * 0.3 + color.greenComponent * 0.6 + color.blueComponent * 0.1;
      look += Math.round(Math.min(1, bright) * 255)
        .toString(16)
        .padStart(2, "0");
    }
  }
  if (!maxSide) return { bounds, look };
  const [rx, ry, rw, rh] = region ?? full;
  const x = Math.max(0, rx);
  const y = Math.max(0, ry);
  const part = [x, y, Math.min(rx + rw, bounds[2]) - x, Math.min(ry + rh, bounds[3]) - y];
  if (part[2] < 1 || part[3] < 1) throw new Refused("This part is outside the window.");
  const pixels = [part[2] * dense, part[3] * dense];
  const factor = Math.min(
    1,
    maxSide / Math.max(...pixels),
    Math.sqrt(maxPixels / (pixels[0] * pixels[1])),
  );
  const size = pixels.map((side) => Math.max(1, Math.floor(side * factor)));
  const png = draw(part, ...size).representationUsingTypeProperties(4, $());
  return { bounds, look, size, image: ObjC.unwrap(png.base64EncodedStringWithOptions(0)) };
}

function same({ bounds }, wanted) {
  if (bounds.some((side, at) => Math.abs(side - wanted[at]) > 0.5)) {
    throw new Refused("The window has moved or changed its size. Take a new screenshot.");
  }
}

function uncovered({ all, number, pid }, x, y) {
  for (const one of all) {
    if (one.kCGWindowNumber === number) return;
    // Menus lie on layers of their own, and belong to the same program.
    if (one.kCGWindowOwnerPID === pid || one.kCGWindowAlpha === 0) continue;
    const { X, Y, Width, Height } = one.kCGWindowBounds;
    if (inside([X, Y, Width, Height], x, y)) {
      throw new Refused("Something else is over the window at this place. Take a new screenshot.");
    }
  }
}

const ROLES = { AXTextField: true, AXTextArea: true, AXComboBox: true };
const LEADS = ["AXButton", "AXMenuItem", "AXLink", "AXTab", "AXPopUpButton"];
// `description()` answers with the kind of the control ("button") when it has no name of its own, so
// the attributes are read directly.
const own = (part, attribute) =>
  attempt(() => String(part.attributes.byName(attribute).value() || ""), "");
const PRESSED = ["AXButton", "AXCheckBox", "AXRadioButton", "AXMenuButton", "AXPopUpButton"];
// Some programs, Calculator among them, name a button only by its identifier. An identifier that
// begins with "_" is made up by the system.
const identifierOf = (part) => {
  if (!PRESSED.includes(attempt(() => part.role(), ""))) return "";
  const identifier = own(part, "AXIdentifier");
  return identifier.startsWith("_") ? "" : identifier;
};
const nameOf = (part) =>
  String(
    attempt(() => part.title(), "") ||
      own(part, "AXDescription") ||
      attempt(() => part.name(), "") ||
      identifierOf(part) ||
      "",
  ).slice(0, 200);

function describe(parts) {
  const part = parts.at(-1);
  if (!part) return { kind: "", names: [], edits: false, secret: false };
  const role = attempt(() => part.role(), "");
  const secret = isSecret(part);
  const near = parts.slice(-4).reverse();
  const lead = near.findIndex((one) => LEADS.includes(attempt(() => one.role(), "")));
  const named = secret ? [] : near.slice(0, lead < 0 ? undefined : lead + 1).map(nameOf);
  return {
    kind: role.replace(/^AX/, ""),
    // Its own name always comes first, also when it has none.
    names: named.filter((name, at) => at === 0 || name),
    edits: role in ROLES,
    secret,
  };
}

const focusOf = ({ program }) =>
  attempt(() => program.attributes.byName("AXFocusedUIElement").value(), undefined);

function notSecret(found) {
  const focus = focusOf(found);
  if ($.IsSecureEventInputEnabled() || (focus && isSecret(focus))) {
    throw new Refused("Only the owner types passwords.");
  }
}

// ---- What the bot sends ----

// How much of this action went out. A move of the mouse alone changes nothing.
let sent = 0;
// Marked as coming from a program, and not from the hardware.
const source = $.CGEventSourceCreate(-1);
const SESSION = 1;
const down = { keys: new Set(), button: undefined };
const MODIFIERS = { 55: 0x100000, 56: 0x20000, 58: 0x80000, 59: 0x40000 };
const flags = () => [...down.keys].reduce((all, key) => all | (MODIFIERS[key] ?? 0), 0);

function sendMouse(kind, x, y, button = 0, clicks = 1) {
  const event = $.CGEventCreateMouseEvent(source, kind, { x, y }, button);
  $.CGEventSetIntegerValueField(event, 1, clicks);
  $.CGEventSetFlags(event, flags());
  $.CGEventPost(SESSION, event);
  if (kind !== MOVED) sent++;
}

function sendKey(key, pressed) {
  if (pressed) down.keys.add(key);
  else down.keys.delete(key);
  const event = $.CGEventCreateKeyboardEvent(source, key, pressed);
  $.CGEventSetFlags(event, flags());
  $.CGEventPost(SESSION, event);
  sent++;
}

function release() {
  for (const key of [...down.keys]) sendKey(key, false);
  if (down.button) {
    const { x, y, button } = down.button;
    down.button = undefined;
    sendMouse(button === 1 ? 4 : button === 2 ? 26 : 2, x, y, button);
  }
}

function press(x, y, button, clicks) {
  check();
  down.button = { x, y, button };
  sendMouse(button === 1 ? 3 : button === 2 ? 25 : 1, x, y, button, clicks);
}

function lift(x, y, button, clicks) {
  down.button = undefined;
  sendMouse(button === 1 ? 4 : button === 2 ? 26 : 2, x, y, button, clicks);
}

function moveTo(found, bounds, x, y) {
  same(found, bounds);
  uncovered(found, x, y);
  check();
  sendMouse(MOVED, x, y);
  delay(0.02);
}

const ACTIONS = {
  // Every action that is not a look has brought its window forward by now.
  front: () => undefined,
  capture: (found, request) => capture(found, request),
  at: (found, { bounds, x, y }) => {
    same(found, bounds);
    uncovered(found, x, y);
    const parts = [];
    walk(found.part, (part, place) => {
      if (inside(place, x, y)) parts.push(part);
    });
    return { part: describe(parts) };
  },
  focused: (found) => {
    const focus = focusOf(found);
    return { part: describe(focus ? [focus] : []) };
  },
  move: (found, { bounds, x, y }) => moveTo(found, bounds, x, y),
  click: (found, { bounds, x, y, button, count: times, with: keys }) => {
    moveTo(found, bounds, x, y);
    // The numbers are 1 left, 2 right and 3 middle outside of macOS.
    const which = button === 2 ? 1 : button === 3 ? 2 : 0;
    for (const key of keys) sendKey(key, true);
    for (let click = 1; click <= times; click++) {
      press(x, y, which, click);
      delay(0.02);
      lift(x, y, which, click);
      delay(0.04);
    }
  },
  drag: (found, { bounds, x, y, toX, toY }) => {
    uncovered(found, toX, toY);
    moveTo(found, bounds, x, y);
    press(x, y, 0, 1);
    delay(0.04);
    for (let i = 1; i <= 12; i++) {
      check();
      const at = { x: x + ((toX - x) * i) / 12, y: y + ((toY - y) * i) / 12 };
      down.button = { ...at, button: 0 };
      sendMouse(6, at.x, at.y);
      delay(0.015);
    }
    delay(0.04);
    lift(toX, toY, 0, 1);
  },
  scroll: (found, { bounds, x, y, right, down: lower }) => {
    moveTo(found, bounds, x, y);
    for (let i = 0; i < Math.max(Math.abs(right), Math.abs(lower)); i++) {
      check();
      const up = i < Math.abs(lower) ? -Math.sign(lower) * 3 : 0;
      const left = i < Math.abs(right) ? -Math.sign(right) * 3 : 0;
      const event = $.CGEventCreateScrollWheelEvent2(source, 1, 2, up, left, 0);
      $.CGEventPost(SESSION, event);
      sent++;
      delay(0.015);
    }
  },
  type: (found, { text }) => {
    notSecret(found);
    // In short pieces, because a piece cannot be stopped in the middle.
    for (const piece of text.match(/.{1,8}/gsu) ?? []) {
      check();
      sent++;
      system.keystroke(piece);
    }
  },
  press: (found, { keys, ms, character, held }) => {
    notSecret(found);
    // A letter sits on another key on another keyboard, and only System Events looks that up.
    if (character) {
      check();
      sent++;
      system.keystroke(character, { using: held.map((name) => `${name} down`) });
      return;
    }
    for (const key of keys) {
      check();
      sendKey(key, true);
    }
    for (let waited = 0; waited < ms; waited += 10) {
      check();
      delay(0.01);
    }
    for (const key of [...keys].reverse()) sendKey(key, false);
  },
};

function answer(request) {
  sent = 0;
  try {
    if (request.action === "arm") armed = counts();
    else if (request.action === "unwatch") armed = undefined;
    else {
      const act = Object.hasOwn(ACTIONS, request.action) && ACTIONS[request.action];
      if (!act) throw new Error("There is no such action.");
      const found = target(request);
      if (!["capture", "at", "focused"].includes(request.action)) bringToFront(found);
      return act(found, request) ?? { done: true };
    }
    return { done: true };
  } catch (error) {
    if (error instanceof Taken) return { taken: true, untouched: sent === 0 };
    if (error instanceof Refused) return { refused: error.message, untouched: sent === 0 };
    return { failed: true };
  } finally {
    release();
  }
}

// biome-ignore lint/correctness/noUnusedVariables: osascript calls it.
function run(argv) {
  if (argv[0] === "watch") return watch();
  const input = $.NSFileHandle.fileHandleWithStandardInput;
  let rest = "";
  print({ ready: true });
  for (;;) {
    const data = input.availableData;
    if (Number(data.length) === 0) return;
    rest += ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, 4));
    const lines = rest.split("\n");
    rest = lines.pop();
    for (const line of lines) {
      const request = JSON.parse(line);
      if (request.action !== "halt") print({ id: request.id, answer: answer(request) });
    }
  }
}
