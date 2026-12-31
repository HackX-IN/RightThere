import { win32 } from "node:path";

/** What the system says a program is. Only the path is always known. */
export interface Program {
  path: string;
  /** Windows: the names its maker built into the file. They stay when the file is renamed. */
  names?: string[] | undefined;
  /** Windows: who signed the file. */
  signer?: string | undefined;
  /** macOS: the bundle id, which also stays when the app is renamed. */
  bundle?: string | undefined;
}

/** A program that the owner told a bot never to use. */
export interface NeverProgram {
  name: string;
  /** Where the system starts it, when the owner picked it from the list of the system. */
  id?: string | undefined;
}

/**
 * Programs that would give a bot more than one app: a way to run commands, the web without our
 * browser's rules, the system's settings, stored passwords, or RightThere and its approvals.
 */
const FILES = [
  "rightthere|node|claude|codex",
  "cmd|powershell|powershell_ise|pwsh|windowsterminal|wt|conhost|openconsole|wsl|bash|sh|zsh|mintty|git-.*",
  "python.*|pyw?|idle|wscript|cscript|mshta|rundll32|regsvr32|msiexec|installer|java|javaw|docker desktop",
  "terminal|iterm2?|warp|alacritty|kitty|ghostty|hyper|wezterm.*|putty|tabby",
  "explorer|finder|taskmgr|regedit|mmc|control|systemsettings|system settings|system preferences|activity monitor|msconfig|services|applicationframehost|script editor|automator|shortcuts",
  "chrome|google chrome|msedge|microsoft edge|firefox|brave|brave browser|opera|vivaldi|arc|safari|chromium|zen|tor browser",
  "code|visual studio code|cursor|windsurf|zed|devenv|xcode|idea64|intellij idea|pycharm64|pycharm|webstorm64|webstorm|sublime_text|sublime text|notepad\\+\\+",
  "1password.*|bitwarden|keepass.*|lastpass|dashlane|keychain access|passwords|credentialmanager|protonpass|proton pass|nordpass",
];
/** As the Start menu and the Applications folder call them. */
const ENTRIES = [
  "command prompt|windows powershell.*|developer (command|powershell).*|.* command prompt|git (bash|cmd|gui)|node\\.js.*|python .*|idle .*|anaconda.*",
  "file explorer|settings|control panel|windows tools|run|registry editor|task manager|task scheduler|services|computer management|event viewer|local security policy|system configuration|component services|system information|windows security|recovery drive|remote desktop.*|quick assist|odbc.*|iscsi.*|print management|steps recorder|uninstall.*|install .*|.*(setup|installer)",
];
const whole = (words: string[]) => new RegExp(`^(${words.join("|")})$`, "i");
const BLOCKED = whole(["electron", ...FILES, ...ENTRIES]);
/**
 * For the names inside a file. Not "electron", which many ordinary apps still carry there, and not
 * the words of the Start menu, which are descriptions. These are what makers give the same files.
 */
const BLOCKED_INSIDE = whole([
  ...FILES,
  "windows command processor|windows terminal.*|(chrome|msedge|brave|vivaldi|opera)_exe",
]);
const BLOCKED_SIGNERS = /\b(1password|agilebits|bitwarden|lastpass|dashlane|nordpass)\b/i;
const BLOCKED_BUNDLES = new RegExp(
  `^(${[
    "com\\.apple\\.(terminal|finder|safari(technologypreview)?|systempreferences|systemsettings|activitymonitor|scripteditor2|automator|shortcuts|keychainaccess|passwords|installer|dt\\.xcode)",
    "com\\.googlecode\\.iterm2|dev\\.warp\\..*|org\\.alacritty|io\\.alacritty|net\\.kovidgoyal\\.kitty|com\\.mitchellh\\.ghostty|co\\.zeit\\.hyper|com\\.github\\.wez\\.wezterm|org\\.tabby",
    "com\\.google\\.chrome(\\.(beta|dev|canary|for\\.testing))?|org\\.chromium\\.chromium|com\\.microsoft\\.edgemac(\\..*)?|org\\.mozilla\\..*|com\\.brave\\.browser(\\.(beta|nightly))?|com\\.operasoftware\\..*|com\\.vivaldi\\.vivaldi|company\\.thebrowser\\..*|app\\.zen-browser\\.zen|org\\.torproject\\.torbrowser",
    "com\\.microsoft\\.vscode(insiders)?|com\\.visualstudio\\.code\\.oss|com\\.exafunction\\.windsurf|dev\\.zed\\..*|com\\.jetbrains\\..*|com\\.sublimetext\\..*",
    "com\\.1password\\..*|com\\.agilebits\\..*|com\\.bitwarden\\..*|org\\.keepassx.*|com\\.lastpass\\..*|com\\.dashlane\\..*|me\\.proton\\.pass\\..*|com\\.nordpass\\..*",
    "org\\.python\\..*|com\\.docker\\.docker|com\\.anthropic\\..*|com\\.openai\\.codex",
  ].join("|")})$`,
  "i",
);

/** "C:\...\Notepad.exe" and "/Applications/Notes.app" become "Notepad" and "Notes". */
export const nameOf = (path: string) => bare(win32.basename(path));
const bare = (name: string) => name.trim().replace(/(\.mui|\.exe|\.app)+$/i, "");

/** Whether no bot may touch this program, whatever it is called now. */
export const isBlocked = ({ path, names = [], signer, bundle }: Program): boolean =>
  BLOCKED.test(nameOf(path)) ||
  path.toLowerCase() === process.execPath.toLowerCase() ||
  names.some((name) => BLOCKED_INSIDE.test(bare(name))) ||
  (!!signer && BLOCKED_SIGNERS.test(signer)) ||
  (!!bundle && BLOCKED_BUNDLES.test(bundle.trim()));

/** "CalculatorApp" and "Microsoft.WindowsCalculator" as separate words in small letters. */
const words = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .toLowerCase()
    .match(/[\p{L}\p{M}\p{N}+#]+/gu)
    ?.join(" ") ?? "";

/** The part of a Store app's id that its folder has too: "Name_version_x64__maker" and "Name_maker!App". */
function family(text: string): string | undefined {
  const folder = /\\WindowsApps\\([^\\_]+)_[^\\]*__([a-z0-9]+)(?:\\|$)/i.exec(text);
  const id = folder ?? /^([^\\!]+)_([a-z0-9]{13})!/i.exec(text);
  return id ? `${id[1]}_${id[2]}`.toLowerCase() : undefined;
}

/**
 * The program of the owner's list that this is, if any. A name counts when its words are found in
 * anything the program is called, so it may match too much. That only makes the list stricter.
 */
export function neverUsed(program: Program, never: NeverProgram[]): NeverProgram | undefined {
  const { path, names = [], bundle = "" } = program;
  const store = family(path);
  const called = [nameOf(path), ...names.map(bare), bundle, store?.split("_")[0] ?? ""].map(words);
  return never.find(({ name, id }) => {
    const wanted = words(bare(name)) || name.trim().toLowerCase();
    if (called.some((one) => ` ${one} `.includes(` ${wanted} `))) return true;
    if (!id) return false;
    if (id.toLowerCase() === path.toLowerCase()) return true;
    if (store && family(id) === store) return true;
    return /\.(exe|app)$/i.test(id) && nameOf(id).toLowerCase() === nameOf(path).toLowerCase();
  });
}
