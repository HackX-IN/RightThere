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
 * Never for a bot, whoever asks: stored passwords, and RightThere with its own approvals, because a
 * bot could press Allow there (decision 95).
 */
const KEPT = ["rightthere", "1password.*|bitwarden|keepass.*|lastpass|dashlane|keychain access"];
const KEPT_TOO = ["passwords|credentialmanager|protonpass|proton pass|nordpass|credential manager"];
/**
 * Programs that run whatever is typed or opened in them. A bot may open and read them, and the owner
 * is asked about each change, because no name of a button says what a command does.
 */
const COMMANDS = [
  "node|claude|codex",
  "cmd|powershell|powershell_ise|pwsh|windowsterminal|wt|conhost|openconsole|wsl|bash|sh|zsh|mintty|git-.*",
  "python.*|pyw?|idle|wscript|cscript|mshta|rundll32|regsvr32|msiexec|installer|java|javaw|docker desktop",
  "terminal|iterm2?|warp|alacritty|kitty|ghostty|hyper|wezterm.*|putty|tabby",
  "taskmgr|regedit|mmc|activity monitor|msconfig|services|script editor|automator|shortcuts",
  "code|visual studio code|cursor|windsurf|zed|devenv|xcode|idea64|intellij idea|pycharm64|pycharm|webstorm64|webstorm|sublime_text|sublime text|notepad\\+\\+",
  "windows command processor|windows terminal.*",
  "command prompt|windows powershell.*|developer (command|powershell).*|.* command prompt|git (bash|cmd|gui)|node\\.js.*|python .*|idle .*|anaconda.*",
  "run|registry editor|task manager|task scheduler|computer management|local security policy|system configuration|component services|remote desktop.*|quick assist|uninstall.*|install .*|.*(setup|installer)",
];
const whole = (words: string[]) => new RegExp(`^(${words.join("|")})$`, "i");
const BLOCKED = whole([...KEPT, ...KEPT_TOO]);
const CAREFUL = whole(COMMANDS);
const BLOCKED_SIGNERS = /\b(1password|agilebits|bitwarden|lastpass|dashlane|nordpass)\b/i;
const BLOCKED_BUNDLES = new RegExp(
  `^(${[
    "app\\.rightthere\\..*|com\\.apple\\.(keychainaccess|passwords)",
    "com\\.1password\\..*|com\\.agilebits\\..*|com\\.bitwarden\\..*|org\\.keepassx.*|com\\.lastpass\\..*|com\\.dashlane\\..*|me\\.proton\\.pass\\..*|com\\.nordpass\\..*",
  ].join("|")})$`,
  "i",
);
const CAREFUL_BUNDLES = new RegExp(
  `^(${[
    "com\\.apple\\.(terminal|activitymonitor|scripteditor2|automator|shortcuts|installer|dt\\.xcode)",
    "com\\.googlecode\\.iterm2|dev\\.warp\\..*|org\\.alacritty|io\\.alacritty|net\\.kovidgoyal\\.kitty|com\\.mitchellh\\.ghostty|co\\.zeit\\.hyper|com\\.github\\.wez\\.wezterm|org\\.tabby",
    "com\\.microsoft\\.vscode(insiders)?|com\\.visualstudio\\.code\\.oss|com\\.exafunction\\.windsurf|dev\\.zed\\..*|com\\.jetbrains\\..*|com\\.sublimetext\\..*",
    "org\\.python\\..*|com\\.docker\\.docker|com\\.anthropic\\..*|com\\.openai\\.codex",
  ].join("|")})$`,
  "i",
);

/** "C:\...\Notepad.exe" and "/Applications/Notes.app" become "Notepad" and "Notes". */
export const nameOf = (path: string) => bare(win32.basename(path));
const bare = (name: string) => name.trim().replace(/(\.mui|\.exe|\.app)+$/i, "");

const isOne = (one: Program, list: RegExp, bundles: RegExp) =>
  list.test(nameOf(one.path)) ||
  (one.names ?? []).some((name) => list.test(bare(name))) ||
  (!!one.bundle && bundles.test(one.bundle.trim()));

/** Whether no bot may touch this program, whatever it is called now. */
export const isBlocked = (one: Program): boolean =>
  isOne(one, BLOCKED, BLOCKED_BUNDLES) ||
  // RightThere while it is being developed. Inside a file this name says nothing: many apps carry it.
  /^electron$/i.test(nameOf(one.path)) ||
  one.path.toLowerCase() === process.execPath.toLowerCase() ||
  (!!one.signer && BLOCKED_SIGNERS.test(one.signer));

/** Whether the owner is asked about every change in this program. */
export const runsCommands = (one: Program): boolean => isOne(one, CAREFUL, CAREFUL_BUNDLES);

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
