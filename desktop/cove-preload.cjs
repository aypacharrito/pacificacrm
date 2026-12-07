const {contextBridge, ipcRenderer} = require("electron");

// The Cove bubble and panel only see this narrow bridge: no Node, no CRM data
// beyond the replies Cove already showed the owner.
contextBridge.exposeInMainWorld("cove", {
  state: () => ipcRenderer.invoke("cove:state"),
  ask: text => ipcRenderer.invoke("cove:ask", String(text || "")),
  toggle: () => ipcRenderer.send("cove:toggle"),
  hide: () => ipcRenderer.send("cove:hide"),
  clear: () => ipcRenderer.send("cove:clear"),
  openMain: tool => ipcRenderer.send("cove:open-main", tool === "dictate" || tool === "attach" ? tool : ""),
  hideBubble: () => ipcRenderer.send("cove:hide-bubble"),
  drag: point => ipcRenderer.send("cove:drag", {cx: Number(point?.cx), cy: Number(point?.cy), offX: Number(point?.offX), offY: Number(point?.offY)}),
  tabMenu: () => ipcRenderer.send("cove:tab-menu"),
  dragEnd: () => ipcRenderer.send("cove:drag-end"),
  onState: callback => {
    if (typeof callback !== "function") return () => {};
    const handler = (_event, value) => callback(value || {});
    ipcRenderer.on("cove:state", handler);
    return () => ipcRenderer.removeListener("cove:state", handler);
  },
  onFocus: callback => {
    if (typeof callback !== "function") return () => {};
    const handler = () => callback();
    ipcRenderer.on("cove:focus", handler);
    return () => ipcRenderer.removeListener("cove:focus", handler);
  },
});
