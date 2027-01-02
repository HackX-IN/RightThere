export interface Connection {
  kind: "local" | "remote";
  origin: string;
  key: string;
}

export interface Choices {
  background: boolean;
  /** How large everything is, 1 being normal. */
  zoom: number;
  login: boolean;
  /** The daily check for a newer version. Missing in an older app. */
  updates?: boolean;
  /** The keys to talk with from any program, or "". Missing in an older app. */
  talk?: string;
  /** Another program has these keys. */
  talkTaken?: boolean;
  /** False while the app is not installed. */
  canLogin: boolean;
  /** Installed from the Microsoft Store. */
  store?: boolean;
}

/** What macOS lets the app do. */
export interface MacAccess {
  microphone: boolean;
  accessibility: boolean;
  screen: boolean;
}

/** The calls that the desktop app adds to the page. In a browser there are none. */
export interface Desktop {
  platform: string;
  connection: () => Promise<Connection>;
  /** Answers with what is wrong, or null when the app is about to open the server. */
  openServer: (address: string, key: string) => Promise<string | null>;
  openThisComputer: () => Promise<null>;
  saveKey: (key: string) => Promise<null>;
  /** A folder picked in the system's own window. Missing in an older app. */
  chooseFolder?: () => Promise<string | null>;
  /** Reads what the owner chose for the app, after changing it when something is given. */
  choices: (
    change?: Partial<Omit<Choices, "canLogin" | "store" | "talkTaken">>,
  ) => Promise<Choices>;
  /** The app's version and a newer one if there is one. "open" also shows its release page. */
  update?: (open?: "open") => Promise<{ version: string; newer: string | null }>;
  /** Only in the small window for talking. `onPress` is told each time these keys go down. */
  onTalk?: (onPress: (keys: string) => void) => void;
  /** Its height, 0 to hide it, and "back" to give the keyboard back to the program before. */
  talkWindow?: (change: number | "back") => Promise<null>;
  /** What macOS allows, after asking for one of them. Null on Windows, missing in an older app. */
  macAccess?: (ask?: keyof MacAccess) => Promise<MacAccess | null>;
  window: (action: "close" | "minimize" | "maximize" | "show") => Promise<null>;
}

declare global {
  interface Window {
    desktop?: Desktop;
  }
}

// The website and the tests load this without a browser.
export const desktop = globalThis.window?.desktop;

export const onThisComputer = ["localhost", "127.0.0.1", "[::1]"].includes(
  globalThis.location?.hostname ?? "",
);
