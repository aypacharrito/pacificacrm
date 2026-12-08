// Cove, always on: a small glass bubble that floats over every app (like a chat
// "dot"), a global hotkey, and a compact glass panel to ask Cove without opening
// the CRM. The panel never talks to the AI directly: questions go to the signed-in
// Pacifica window, which runs them through its own Cove (same workspace, same
// rules, nothing sent without review) and mirrors the reply back here.
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import {randomUUID} from "node:crypto";

export const COVE_HOTKEYS = ["Alt+Space", "Control+Alt+Space", "Control+Shift+Space"];
// The Cove tab: pinned flush to the left or right edge (a small side tab), or left floating anywhere as a glass pill.
export const TAB = {docked: {width: 56, height: 64}, floating: {width: 132, height: 56}};
const SNAP = 48, PANEL = {width: 400, height: 560}, GAP = 10, MAX_MESSAGES = 30;

// Windows 11 22H2 (build 22621) and later can blur what is behind a window (acrylic).
export function supportsAcrylic(platform = process.platform, release = os.release()) {
  if (platform !== "win32") return false;
  const build = Number(String(release).split(".")[2]);
  return Number.isFinite(build) && build >= 22621;
}

export function readCoveSettings(file) {
  const defaults = {enabled: true, bubble: true, position: null, dock: "right", hotkey: COVE_HOTKEYS[0], openAtLogin: false, trayHintShown: false};
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    return {
      enabled: value.enabled !== false,
      bubble: value.bubble !== false,
      position: Number.isFinite(value.position?.x) && Number.isFinite(value.position?.y) ? {x: value.position.x, y: value.position.y} : null,
      // Older versions always snapped the bubble to a side, so a missing value means "pinned" (side worked out later).
      dock: value.dock === "left" || value.dock === "right" || value.dock === "none" ? value.dock : "auto",
      hotkey: COVE_HOTKEYS.includes(value.hotkey) ? value.hotkey : defaults.hotkey,
      openAtLogin: value.openAtLogin === true,
      trayHintShown: value.trayHintShown === true,
    };
  } catch { return defaults; }
}

export function writeCoveSettings(file, settings) {
  try {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file + ".tmp", JSON.stringify(settings));
    fs.renameSync(file + ".tmp", file);
  } catch (error) { console.warn("[Pacifica Cove settings]", error?.message || error); }
}

// Keep the bubble fully on a display's work area, and place the panel beside it
// on whichever side has room (above/left first, like a chat head in a corner).
export function clampToArea(point, size, area) {
  return {
    x: Math.round(Math.max(area.x, Math.min(point.x, area.x + area.width - size.width))),
    y: Math.round(Math.max(area.y, Math.min(point.y, area.y + area.height - size.height))),
  };
}
// Where the tab goes when it is let go: within SNAP px of a side edge it pins flush to that side; anywhere else it stays put.
export function settleTab(bounds, area, snap = SNAP) {
  if (bounds.x - area.x <= snap) return {dock: "left", ...clampToArea({x: area.x, y: bounds.y}, TAB.docked, area), ...TAB.docked};
  if (area.x + area.width - (bounds.x + bounds.width) <= snap) {
    return {dock: "right", ...clampToArea({x: area.x + area.width - TAB.docked.width, y: bounds.y}, TAB.docked, area), ...TAB.docked};
  }
  return {dock: "none", ...clampToArea(bounds, TAB.floating, area), ...TAB.floating};
}
export function panelBesideBubble(bubble, area, panel = PANEL) {
  const right = bubble.x + bubble.width / 2 > area.x + area.width / 2;
  const below = bubble.y + bubble.height / 2 < area.y + area.height / 2;
  const x = right ? bubble.x + bubble.width - panel.width : bubble.x;
  const y = below ? bubble.y + bubble.height + GAP : bubble.y - panel.height - GAP;
  return clampToArea({x, y}, panel, area);
}

export function createCove({app, BrowserWindow, screen, globalShortcut, Tray, Menu, nativeImage, ipcMain, dir, getMainWindow, showMainWindow, getTheme, isBusy = () => false}) {
  const file = path.join(app.getPath("userData"), "cove-settings.json");
  let settings = readCoveSettings(file);
  let bubble = null, panel = null, tray = null, hotkey = "";
  let activity = "idle", connected = false, unread = false;
  let messages = [];
  const pending = new Map();
  const save = () => writeCoveSettings(file, settings);
  const icon = path.join(dir, "assets", "pacifica.ico");

  const state = () => ({activity, connected, unread, messages, theme: getTheme(), hotkey, dock: settings.dock === "left" || settings.dock === "right" ? settings.dock : "none"});
  const publish = () => {
    for (const win of [bubble, panel]) if (win && !win.isDestroyed()) win.webContents.send("cove:state", state());
    refreshTray();
  };
  // The CRM hides its own Cove pill while the desktop bubble is showing, so there is one Cove on screen.
  const tellMain = () => {
    const main = getMainWindow();
    if (main && !main.isDestroyed()) main.webContents.send("pacifica:cove-bubble", Boolean(settings.enabled && settings.bubble));
  };
  const secure = win => {
    win.webContents.setWindowOpenHandler(() => ({action: "deny"}));
    win.webContents.on("will-navigate", event => event.preventDefault());
  };

  const tabSize = () => settings.dock === "left" || settings.dock === "right" ? TAB.docked : TAB.floating;
  function bubbleBounds() {
    const primary = screen.getPrimaryDisplay().workArea;
    const point = settings.position || {x: primary.x + primary.width - TAB.docked.width, y: primary.y + Math.round(primary.height * 0.62)};
    const area = screen.getDisplayMatching({...point, ...TAB.docked}).workArea;
    if (settings.dock !== "left" && settings.dock !== "right" && settings.dock !== "none") settings.dock = point.x + TAB.docked.width / 2 < area.x + area.width / 2 ? "left" : "right";
    const size = tabSize();
    const x = settings.dock === "left" ? area.x : settings.dock === "right" ? area.x + area.width - size.width : point.x;
    return {...clampToArea({x, y: point.y}, size, area), ...size};
  }
  function setDock(dock) {
    if (!bubble || bubble.isDestroyed()) { settings.dock = dock; save(); return; }
    const bounds = bubble.getBounds(), area = screen.getDisplayMatching(bounds).workArea;
    let next;
    if (dock === "none") {
      // Float it a little way in from the side it was pinned to.
      const x = bounds.x - area.x < area.x + area.width - bounds.x - bounds.width ? area.x + 24 : area.x + area.width - TAB.floating.width - 24;
      next = {dock, ...clampToArea({x, y: bounds.y}, TAB.floating, area), ...TAB.floating};
    } else next = settleTab({...bounds, x: dock === "left" ? area.x : area.x + area.width - bounds.width}, area);
    applyTab(next);
  }
  function applyTab(next) {
    const {dock, ...bounds} = next;
    settings.dock = dock; settings.position = {x: bounds.x, y: bounds.y}; save();
    bubble?.setBounds(bounds, true);
    publish();
    if (panel?.isVisible()) placePanel();
  }

  function createBubble() {
    if (bubble && !bubble.isDestroyed()) return bubble;
    bubble = new BrowserWindow({
      ...bubbleBounds(), frame: false, transparent: true, resizable: false, movable: true, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, show: false, hasShadow: false, focusable: true, alwaysOnTop: true, title: "Cove",
      backgroundColor: "#00000000",
      webPreferences: {preload: path.join(dir, "cove-preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: true},
    });
    bubble.setAlwaysOnTop(true, "floating");
    bubble.setVisibleOnAllWorkspaces(true, {visibleOnFullScreen: true});
    secure(bubble);
    bubble.once("ready-to-show", () => { if (settings.enabled && settings.bubble) bubble?.showInactive(); });
    bubble.on("closed", () => { bubble = null; });
    void bubble.loadFile(path.join(dir, "cove.html"), {query: {surface: "bubble"}});
    return bubble;
  }

  function createPanel() {
    if (panel && !panel.isDestroyed()) return panel;
    panel = new BrowserWindow({
      // A fully transparent window: the page draws the rounded glass card and its shadow, so the corners are smooth.
      // (Windows acrylic fills the whole rectangle and left square, jagged edges around the rounded card.)
      width: PANEL.width, height: PANEL.height, frame: false, resizable: false, show: false, transparent: true,
      backgroundColor: "#00000000", hasShadow: false, thickFrame: false,
      skipTaskbar: true, alwaysOnTop: true, minimizable: false, maximizable: false, fullscreenable: false, title: "Cove",
      webPreferences: {preload: path.join(dir, "cove-preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true},
    });
    panel.setAlwaysOnTop(true, "floating");
    panel.setVisibleOnAllWorkspaces(true, {visibleOnFullScreen: true});
    secure(panel);
    panel.on("closed", () => { panel = null; });
    panel.on("show", () => { unread = false; publish(); });
    void panel.loadFile(path.join(dir, "cove.html"), {query: {surface: "panel"}});
    return panel;
  }

  function placePanel() {
    if (!panel || panel.isDestroyed()) return;
    const anchor = bubble && !bubble.isDestroyed() && bubble.isVisible() ? bubble.getBounds() : null;
    const {width, height} = PANEL; // fixed size, so a scaled display can't make it creep
    if (anchor) {
      const area = screen.getDisplayMatching(anchor).workArea;
      const spot = panelBesideBubble(anchor, area, {width, height});
      panel.setBounds({x: spot.x, y: spot.y, width, height});
    } else {
      // Hotkey with the bubble hidden: open centered near the top, like Spotlight.
      const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
      panel.setBounds({x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + area.height * 0.18), width, height});
    }
  }

  function openPanel() {
    if (!settings.enabled) return;
    const win = createPanel();
    placePanel();
    const reveal = () => { if (win.isDestroyed()) return; win.show(); win.focus(); win.webContents.send("cove:focus"); publish(); };
    if (win.webContents.isLoading()) win.webContents.once("did-finish-load", reveal); else reveal();
  }
  function hidePanel() { if (panel && !panel.isDestroyed() && panel.isVisible()) panel.hide(); }
  function togglePanel() { if (panel && !panel.isDestroyed() && panel.isVisible() && panel.isFocused()) hidePanel(); else openPanel(); }

  function registerHotkey() {
    if (hotkey) { try { globalShortcut.unregister(hotkey); } catch {} hotkey = ""; }
    if (!settings.enabled) return;
    const order = [settings.hotkey, ...COVE_HOTKEYS.filter(key => key !== settings.hotkey)];
    for (const key of order) {
      try { if (globalShortcut.register(key, togglePanel)) { hotkey = key; break; } } catch {}
    }
  }

  function setBubbleVisible(visible) {
    settings.bubble = visible; save();
    if (visible && settings.enabled) { const win = createBubble(); if (!win.webContents.isLoading()) win.showInactive(); }
    else bubble?.hide();
    tellMain(); refreshTray();
  }
  function setEnabled(enabled) {
    settings.enabled = enabled; save();
    if (!enabled) { bubble?.hide(); hidePanel(); }
    else if (settings.bubble) setBubbleVisible(true);
    registerHotkey(); tellMain(); refreshTray();
  }

  function trayImage() {
    try { const image = nativeImage.createFromPath(icon); return image.isEmpty() ? nativeImage.createEmpty() : image.resize({width: 16, height: 16}); }
    catch { return nativeImage.createEmpty(); }
  }
  function refreshTray() {
    if (!tray || tray.isDestroyed()) return;
    tray.setToolTip(activity === "working" ? "Pacifica · Cove is thinking" : "Pacifica · Cove is on");
    tray.setContextMenu(Menu.buildFromTemplate([
      {label: hotkey ? `Ask Cove\t${hotkey.replace("Control", "Ctrl")}` : "Ask Cove", enabled: settings.enabled, click: openPanel},
      {label: "Open Pacifica", click: showMainWindow},
      {type: "separator"},
      {label: "Cove is always on", type: "checkbox", checked: settings.enabled, click: item => setEnabled(item.checked)},
      {label: "Show Cove bubble", type: "checkbox", checked: settings.bubble, enabled: settings.enabled, click: item => setBubbleVisible(item.checked)},
      {label: "Shortcut", enabled: settings.enabled, submenu: COVE_HOTKEYS.map(key => ({
        label: key.replace("Control", "Ctrl"), type: "radio", checked: hotkey === key,
        click: () => { settings.hotkey = key; save(); registerHotkey(); refreshTray(); },
      }))},
      {label: "Start Pacifica when I sign in", type: "checkbox", checked: settings.openAtLogin, visible: process.platform === "win32", click: item => {
        settings.openAtLogin = item.checked; save();
        try { app.setLoginItemSettings({openAtLogin: item.checked, args: ["--background"]}); } catch {}
      }},
      {type: "separator"},
      {label: "Quit Pacifica", click: () => { app.quit(); }},
    ]));
  }
  function createTray() {
    if (tray && !tray.isDestroyed()) return;
    tray = new Tray(trayImage());
    tray.on("click", showMainWindow);
    tray.on("double-click", showMainWindow);
    refreshTray();
  }

  function reply(id, text, {review = false, error = false} = {}) {
    if (!pending.has(id)) return;
    clearTimeout(pending.get(id)); pending.delete(id);
    messages = [...messages, {id: randomUUID(), role: "cove", text: String(text || "").slice(0, 6000), review, error, at: Date.now()}].slice(-MAX_MESSAGES);
    if (!panel || panel.isDestroyed() || !panel.isVisible()) unread = true;
    if (!pending.size && activity === "working") activity = "idle";
    publish();
  }

  function ask(text) {
    const question = String(text || "").trim().slice(0, 4000);
    if (!question) return false;
    const id = randomUUID();
    messages = [...messages, {id: randomUUID(), role: "you", text: question, at: Date.now()}].slice(-MAX_MESSAGES);
    const main = getMainWindow();
    pending.set(id, setTimeout(() => reply(id, "Cove didn’t answer in time. Open Pacifica to see if the request finished.", {error: true}), 120000));
    if (!main || main.isDestroyed() || !connected) {
      reply(id, "Open Pacifica and sign in, then ask again. Cove works from your signed-in workspace.", {error: true});
      return true;
    }
    if (isBusy()) {
      reply(id, "You’re on a call. Cove will be here when the call is saved.", {error: true});
      return true;
    }
    activity = "working"; publish();
    main.webContents.send("pacifica:cove-ask", {id, text: question});
    return true;
  }

  const fromCove = event => [bubble, panel].some(win => win && !win.isDestroyed() && event.sender === win.webContents);
  ipcMain.handle("cove:state", event => fromCove(event) ? state() : null);
  ipcMain.handle("cove:ask", (event, text) => fromCove(event) ? ask(text) : false);
  // The bubble's own click: pressing the bubble focuses the bubble window first, so the panel is never
  // "focused" at that moment. Toggle on visibility alone, or a second click reopens instead of closing.
  ipcMain.on("cove:toggle", event => {
    if (!fromCove(event)) return;
    if (panel && !panel.isDestroyed() && panel.isVisible()) hidePanel(); else openPanel();
  });
  ipcMain.on("cove:hide", event => { if (fromCove(event)) hidePanel(); });
  ipcMain.on("cove:clear", event => { if (fromCove(event)) { messages = []; publish(); } });
  ipcMain.on("cove:open-main", (event, tool) => {
    if (!fromCove(event)) return;
    hidePanel(); showMainWindow();
    const main = getMainWindow();
    main?.webContents.send("pacifica:cove-open");
    // Start voice input or the file picker in Pacifica's Cove. Run with a user gesture (second argument) so Chromium
    // allows the picker and the microphone. Only these two fixed names are ever sent.
    if (main && (tool === "dictate" || tool === "attach")) {
      setTimeout(() => { if (!main.isDestroyed()) void main.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent("pacifica:cove-tool",{detail:${JSON.stringify(tool)}}))`, true).catch(() => {}); }, 250);
    }
  });
  ipcMain.on("cove:hide-bubble", event => { if (fromCove(event)) setBubbleVisible(false); });
  // Right-click on the tab: pin it to a side, let it float, or hide it.
  ipcMain.on("cove:tab-menu", event => {
    if (!bubble || event.sender !== bubble.webContents) return;
    Menu.buildFromTemplate([
      {label: "Pin to left side", type: "radio", checked: settings.dock === "left", click: () => setDock("left")},
      {label: "Pin to right side", type: "radio", checked: settings.dock === "right", click: () => setDock("right")},
      {label: "Float anywhere", type: "radio", checked: settings.dock === "none", click: () => setDock("none")},
      {type: "separator"},
      {label: "Hide Cove tab", click: () => setBubbleVisible(false)},
    ]).popup?.({window: bubble});
  });
  // While dragging, the tab is a floating pill centred under the pointer; letting go pins it to a side or leaves it there.
  let dragging = false;
  ipcMain.on("cove:drag", (event, point) => {
    if (!bubble || event.sender !== bubble.webContents || !point) return;
    const cx = Number(point.cx), cy = Number(point.cy);
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
    if (!dragging) { dragging = true; if (settings.dock !== "none") { settings.dock = "dragging"; publish(); } }
    // setBounds with a fixed size: on Windows with display scaling, repeated setPosition
    // calls make a frameless transparent window grow a pixel at a time while it is dragged.
    const size = TAB.floating;
    const offX = settings.dock === "dragging" ? size.width / 2 : Number(point.offX), offY = settings.dock === "dragging" ? size.height / 2 : Number(point.offY);
    if (!Number.isFinite(offX) || !Number.isFinite(offY)) return;
    bubble.setBounds({x: Math.round(cx - offX), y: Math.round(cy - offY), ...size});
    if (panel?.isVisible()) placePanel();
  });
  ipcMain.on("cove:drag-end", event => {
    if (!bubble || event.sender !== bubble.webContents) return;
    dragging = false;
    const bounds = bubble.getBounds();
    applyTab(settleTab(bounds, screen.getDisplayMatching(bounds).workArea));
  });

  // Main window side: the signed-in CRM page says it can answer, reports activity and replies.
  function fromMain(event) { const main = getMainWindow(); return Boolean(main && event.sender === main.webContents); }
  ipcMain.on("pacifica:cove-ready", (event, ready) => { if (!fromMain(event)) return; connected = ready !== false; tellMain(); publish(); });
  ipcMain.on("pacifica:cove-activity", (event, value) => {
    if (!fromMain(event) || typeof value !== "string") return;
    activity = pending.size && value === "idle" ? "working" : value.slice(0, 20); publish();
  });
  ipcMain.on("pacifica:cove-reply", (event, value) => {
    if (!fromMain(event) || !value || typeof value.id !== "string") return;
    reply(value.id, value.text, {review: value.review === true, error: value.error === true});
  });

  return {
    start() {
      createTray();
      registerHotkey();
      if (settings.enabled && settings.bubble) createBubble();
      if (process.platform === "win32") {
        try { app.setLoginItemSettings({openAtLogin: settings.openAtLogin, args: ["--background"]}); } catch {}
      }
      screen.on("display-removed", () => { if (bubble && !bubble.isDestroyed()) bubble.setBounds(bubbleBounds()); });
    },
    // When the main window closes we stay in the tray so Cove keeps running.
    keepRunning: () => settings.enabled,
    firstHide() {
      if (settings.trayHintShown || !tray || tray.isDestroyed()) return;
      settings.trayHintShown = true; save();
      try { tray.displayBalloon?.({iconType: "info", title: "Pacifica is still on", content: `Cove stays in the corner. Press ${hotkey.replace("Control", "Ctrl") || "the Cove bubble"} to ask. Quit from this icon.`}); } catch {}
    },
    mainNavigated() { connected = false; for (const [id] of pending) reply(id, "Pacifica reloaded before Cove answered. Ask again.", {error: true}); publish(); },
    theme: publish,
    dispose() {
      try { globalShortcut.unregisterAll(); } catch {}
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
      tray?.destroy(); tray = null;
    },
  };
}
