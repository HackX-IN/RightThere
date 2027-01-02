import { expect, it, vi } from "vitest";
import { type AccessParts, macAccess } from "../src/mac-access.ts";

function parts(change: Partial<AccessParts> = {}) {
  const openPane = vi.fn<(pane: string) => void>();
  return {
    platform: "darwin" as const,
    status: vi.fn(() => "not-determined"),
    isTrusted: vi.fn(() => false),
    askMicrophone: vi.fn(async () => true),
    askScreen: vi.fn(async () => []),
    ...change,
    openPane,
  };
}

it("only looks unless it is asked, and never shows a question then", async () => {
  const mac = parts();
  expect(await macAccess(mac)).toEqual({ microphone: false, accessibility: false, screen: false });
  expect(mac.isTrusted).not.toHaveBeenCalledWith(true);
  expect(mac.askMicrophone).not.toHaveBeenCalled();
  expect(mac.askScreen).not.toHaveBeenCalled();
  expect(mac.openPane).not.toHaveBeenCalled();
});

it("opens the page where the owner gives what is missing, and nothing for what is there", async () => {
  const mac = parts({ status: vi.fn((kind) => (kind === "microphone" ? "denied" : "granted")) });
  await macAccess(mac, "accessibility");
  await macAccess(mac, "microphone");
  await macAccess(mac, "screen");
  expect(mac.openPane.mock.calls).toEqual([["Privacy_Accessibility"], ["Privacy_Microphone"]]);
  expect(mac.askMicrophone).not.toHaveBeenCalled();
});

it("lets the system ask for the microphone the first time, without its settings", async () => {
  const mac = parts();
  await macAccess(mac, "microphone");
  expect(mac.askMicrophone).toHaveBeenCalledOnce();
  expect(mac.openPane).not.toHaveBeenCalled();
});

it("has nothing to say on another system", async () => {
  expect(await macAccess(parts({ platform: "win32" }), "screen")).toBeNull();
});
