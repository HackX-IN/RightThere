export interface Connection {
  kind: "local" | "remote";
  origin: string;
  key: string;
}

/** The calls that the desktop app adds to the page. In a browser there are none. */
export interface Desktop {
  platform: string;
  connection: () => Promise<Connection>;
  /** Answers with what is wrong, or null when the app is about to open the server. */
  openServer: (address: string, key: string) => Promise<string | null>;
  openThisComputer: () => Promise<null>;
  saveKey: (key: string) => Promise<null>;
  window: (action: "close" | "minimize" | "maximize") => Promise<null>;
}

declare global {
  interface Window {
    desktop?: Desktop;
  }
}

export const desktop = window.desktop;

export const onThisComputer = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
