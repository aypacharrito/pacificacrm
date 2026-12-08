"use strict";
(() => {
  const api = window.cove;
  const surface = new URLSearchParams(location.search).get("surface") === "panel" ? "panel" : "bubble";
  const body = document.body, root = document.documentElement;
  body.dataset.surface = surface;
  document.getElementById(surface).hidden = false;
  const statusText = {idle: "Ready", working: "Thinking…", sending: "Sending…", ready: "Reply ready", listening: "Listening", speaking: "Speaking", error: "Needs attention"};
  let current = {messages: []};

  function apply(state) {
    current = state || current;
    root.dataset.theme = current.theme === "light" ? "light" : "dark";
    body.dataset.activity = current.activity || "idle";
    body.dataset.connected = String(current.connected !== false);
    body.dataset.unread = String(Boolean(current.unread));
    if (surface === "bubble") {
      body.dataset.dock = current.dock === "left" || current.dock === "none" ? current.dock : "right";
      const orb = document.getElementById("orb");
      orb.setAttribute("aria-label", current.connected === false ? "Cove · open Pacifica to sign in" : "Ask Cove · " + (statusText[current.activity] || "Ready"));
      orb.title = current.hotkey ? "Cove · " + current.hotkey.replace("Control", "Ctrl") : "Cove";
      return;
    }
    document.getElementById("status").textContent = current.connected === false ? "Open Pacifica to sign in" : (statusText[current.activity] || "Ready");
    const key = (current.hotkey || "").replace("Control", "Ctrl");
    const hint = document.getElementById("shortcut");
    hint.replaceChildren();
    if (key) { hint.append("Press "); const k = document.createElement("kbd"); k.textContent = key; hint.append(k, " anywhere"); }
    renderMessages();
  }

  // ---------- Tab: click to toggle, drag to pin to a side or leave anywhere, right-click for pin options ----------
  if (surface === "bubble") {
    const orb = document.getElementById("orb");
    let start = null, moved = false;
    orb.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      orb.setPointerCapture(event.pointerId);
      start = {x: event.screenX, y: event.screenY, offX: event.clientX, offY: event.clientY};
      moved = false;
    });
    orb.addEventListener("pointermove", event => {
      if (!start) return;
      if (!moved && Math.hypot(event.screenX - start.x, event.screenY - start.y) < 4) return;
      moved = true; orb.dataset.dragging = "true";
      api.drag({cx: event.screenX, cy: event.screenY, offX: start.offX, offY: start.offY});
    });
    const finish = event => {
      if (!start) return;
      try { orb.releasePointerCapture(event.pointerId); } catch {}
      start = null; orb.dataset.dragging = "false";
      if (moved) api.dragEnd(); else api.toggle();
    };
    orb.addEventListener("pointerup", finish);
    orb.addEventListener("pointercancel", finish);
    orb.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); api.toggle(); } });
    orb.addEventListener("contextmenu", event => { event.preventDefault(); if (api.tabMenu) api.tabMenu(); else api.hideBubble(); });
  }

  // ---------- Panel ----------
  const scroll = document.getElementById("scroll"), empty = document.getElementById("empty");
  const input = document.getElementById("input"), send = document.getElementById("send");
  let rendered = "";
  function icon(id) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", "#" + id); svg.append(use); return svg;
  }
  function renderMessages() {
    const messages = Array.isArray(current.messages) ? current.messages : [];
    const working = current.activity === "working" && messages.length && messages[messages.length - 1].role === "you";
    const signature = messages.map(m => m.id).join(",") + ":" + working;
    if (signature === rendered) return;
    rendered = signature;
    empty.hidden = messages.length > 0;
    document.getElementById("clear").hidden = !messages.length;
    scroll.querySelectorAll(".msg,.typing").forEach(node => node.remove());
    for (const message of messages) {
      const node = document.createElement("div");
      node.className = "msg " + (message.role === "you" ? "you" : "cove") + (message.error ? " error" : "");
      node.textContent = message.text;
      if (message.review) {
        const link = document.createElement("button");
        link.type = "button"; link.className = "review";
        link.append("Review in Pacifica", icon("i-out"));
        link.addEventListener("click", () => api.openMain());
        node.append(document.createElement("br"), link);
      }
      scroll.append(node);
    }
    if (working) {
      const typing = document.createElement("div");
      typing.className = "typing"; typing.setAttribute("aria-label", "Cove is thinking");
      typing.append(document.createElement("i"), document.createElement("i"), document.createElement("i"));
      scroll.append(typing);
    }
    requestAnimationFrame(() => scroll.scrollTo({top: scroll.scrollHeight, behavior: "smooth"}));
  }
  function grow() {
    input.style.height = "auto";
    input.style.height = Math.min(120, input.scrollHeight) + "px";
    send.disabled = !input.value.trim();
  }
  async function submit(text) {
    const question = String(text ?? input.value).trim();
    if (!question) return;
    input.value = ""; grow();
    await api.ask(question);
  }
  if (surface === "panel") {
    input.addEventListener("input", grow);
    input.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); void submit(); }
    });
    document.getElementById("composer").addEventListener("submit", event => { event.preventDefault(); void submit(); });
    document.querySelectorAll(".tile").forEach(tile => tile.addEventListener("click", () => void submit(tile.dataset.prompt)));
    document.getElementById("close").addEventListener("click", () => api.hide());
    document.getElementById("open-main").addEventListener("click", () => api.openMain());
    // Voice input and attachments run in Pacifica's own Cove, which has the microphone, transcription and uploads.
    document.getElementById("mic").addEventListener("click", () => api.openMain("dictate"));
    document.getElementById("attach").addEventListener("click", () => api.openMain("attach"));
    document.getElementById("clear").addEventListener("click", () => api.clear());
    document.addEventListener("keydown", event => { if (event.key === "Escape") api.hide(); });
    api.onFocus(() => {
      const panel = document.getElementById("panel");
      panel.style.animation = "none"; void panel.offsetWidth; panel.style.animation = "";
      input.focus();
    });
  }

  api.onState(apply);
  void api.state().then(apply);
})();
