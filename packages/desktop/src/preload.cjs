// Runs in the sandbox, where only CommonJS works. The page gets these calls and nothing else.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  platform: process.platform,
  connection: () => ipcRenderer.invoke("connection"),
  openServer: (address, key) => ipcRenderer.invoke("use-server", { address, key }),
  openThisComputer: () => ipcRenderer.invoke("use-this-computer"),
  window: (action) => ipcRenderer.invoke("window", action),
  choices: (change) => ipcRenderer.invoke("choices", change),
  saveKey: (key) => ipcRenderer.invoke("save-key", key),
  update: (open) => ipcRenderer.invoke("update", open),
  onTalk: (press) => {
    ipcRenderer.removeAllListeners("talk");
    ipcRenderer.on("talk", (_event, keys) => press(keys));
  },
  talkWindow: (change) => ipcRenderer.invoke("talk-window", change),
  macAccess: (ask) => ipcRenderer.invoke("mac-access", ask),
  chooseFolder: () => ipcRenderer.invoke("choose-folder"),
});
