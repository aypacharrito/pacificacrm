import test from "node:test";
import assert from "node:assert/strict";
import React, {act} from "react";
import {JSDOM} from "jsdom";
import MessagesCenter from "../../app/components/MessagesCenter.tsx";
import {defaultWorkspaceProfile} from "../../app/lib/workspace-profile.ts";

const contacts = ["Lucía", "Mateo"].map((name, index) => ({
  id: index + 1, name, phone: `818555010${index}`, email: `contact${index}@example.test`,
  stage: "New lead", outcome: "Not contacted", notes: "", product: "Home", city: "",
  line: "home-auto", followUp: "", importedAt: "", lastContact: "", sourceDisposition: "",
  doNotCall: false, smsConsent: true, emailConsent: true,
}));

async function fixture(t, {send, upload} = {}) {
  const dom = new JSDOM('<div id="root"></div>', {url: "https://crm.test", pretendToBeVisual: true});
  const w = dom.window;
  Object.assign(globalThis, {window: w, document: w.document, Element: w.Element, Node: w.Node,
    Event: w.Event, HTMLTextAreaElement: w.HTMLTextAreaElement, IS_REACT_ACT_ENVIRONMENT: true});
  const oldFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options = {}) => {
    if (options.method === "POST" && url === "/api/message-media") {
      const file = options.body.get("file");
      if (upload) return upload(file, options.signal);
      return Response.json({attachment: {name: file.name, size: file.size, type: file.type,
        url: "https://crm.test/media/" + file.name, expiresAt: Date.now() + 86400000}});
    }
    if (options.method === "POST" && url === "/api/twilio/messages") {
      const payload = JSON.parse(options.body);
      sent.push(payload);
      if (send) return send(payload);
      throw Error("Unexpected send");
    }
    return Response.json({messages: [], leads: [], phone: "+18185550199", sending: {configured: true},
      configured: true, from: "team@example.test", provider: "resend"});
  };
  const {createRoot} = await import("react-dom/client");
  const root = createRoot(document.getElementById("root"));
  t.after(async () => {
    await act(async () => root.unmount());
    globalThis.fetch = oldFetch;
    w.close();
  });
  await act(async () => root.render(React.createElement(MessagesCenter, {
    workspaceId: "draft-test", profile: defaultWorkspaceProfile, leads: contacts, initialLeadId: 1,
    onPatch() {}, onProfileChange() {}, onOpenContact() {}, onCloseLead() {},
  })));
  const click = async el => { assert.ok(el); await act(async () => el.click()); };
  const choose = name => click([...document.querySelectorAll(".message-contacts button")].find(el => el.querySelector("b")?.textContent === name));
  const channel = value => click(document.getElementById("message-tab-" + value));
  const write = async value => {
    const field = document.querySelector("textarea");
    Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype, "value").set.call(field, value);
    await act(async () => field.dispatchEvent(new w.Event("input", {bubbles: true})));
  };
  const attach = async name => {
    const input = document.querySelector('.message-thread input[type="file"]');
    Object.defineProperty(input, "files", {value: [new File(["sample PDF"], name, {type: "application/pdf"})], configurable: true});
    await act(async () => input.dispatchEvent(new w.Event("change", {bubbles: true})));
  };
  const files = () => [...document.querySelectorAll(".message-attachment-chips button")].map(el => el.getAttribute("aria-label"));
  await act(async () => new Promise(resolve => setTimeout(resolve, 15)));
  return {choose, channel, write, attach, files, click, sent};
}

test("pins, compose and wallpaper use the same thread and a member’s saved choices", async t => {
  const ui = await fixture(t);
  const action = (scope, name) => [...document.querySelectorAll(scope+" button")].find(el => el.textContent === name);
  await ui.click(action(".thread-contact-actions", "Pin"));
  assert.equal(document.querySelector(".conversation-pins button").getAttribute("aria-label"), "Lucía");
  await ui.click(action(".thread-contact-actions", "Wallpaper"));
  await ui.click(action('[role="dialog"]', "Photo"));
  await ui.click(action('[role="dialog"]', "Cancel"));
  assert.equal(document.querySelector(".message-thread").dataset.wallpaper, "color");
  await ui.click(action(".thread-contact-actions", "Wallpaper"));
  await ui.click(action('[role="dialog"]', "Gradient"));
  await ui.click(action('[role="dialog"]', "Done"));
  assert.equal(document.querySelector(".message-thread").dataset.wallpaper, "gradient");
  const saved = Object.keys(window.localStorage).find(key=>key.startsWith("pacifica:messages:view:"));
  assert.deepEqual(JSON.parse(window.localStorage.getItem(saved)), {pins:[1], wallpaper:"gradient", blur:false});
  await ui.click(document.querySelector(".inbox-compose"));
  await ui.click([...document.querySelectorAll(".conversation-recipient-list button")].find(el=>el.textContent.includes("Mateo")));
  assert.equal(document.querySelector(".thread-contact b").textContent,"Mateo");
  await ui.click(document.querySelector(".conversation-pins button"));
  assert.equal(document.querySelector(".thread-contact b").textContent,"Lucía");
});

test("dragging the phone tray follows the pointer, cancels cleanly, and snaps once on release", async t => {
  const ui = await fixture(t);
  await ui.click(document.querySelector(".composer-plus"));
  await ui.click([...document.querySelectorAll(".tray-categories button")].find(node=>node.textContent.includes("Emoji")));
  const handle = document.querySelector(".tray-handle"), tray = document.querySelector(".composer-tray");
  tray.getBoundingClientRect = () => ({height:350});
  async function pointer(type,y) {
    const event = new window.MouseEvent(type,{bubbles:true,button:0,clientY:y});
    Object.defineProperties(event,{pointerId:{value:1},isPrimary:{value:true}});
    await act(async()=>handle.dispatchEvent(event));
  }
  await pointer("pointerdown",500);
  await pointer("pointermove",430);
  assert.equal(tray.style.getPropertyValue("--tray-height"),"420px");
  await pointer("pointercancel",430);
  assert.equal(tray.style.getPropertyValue("--tray-height"),"");
  assert.equal(handle.getAttribute("aria-expanded"),"false");
  await pointer("pointerdown",500);
  await pointer("pointermove",400);
  await pointer("pointerup",400);
  await act(async()=>handle.dispatchEvent(new window.MouseEvent("click",{bubbles:true,detail:1})));
  assert.equal(handle.getAttribute("aria-expanded"),"true");
  assert.equal(tray.style.getPropertyValue("--tray-height"),"");
});

test("the phone tray expands and inserts the selected emoji at the Spanish draft caret", async t => {
  const ui = await fixture(t);
  await ui.write("Hola, Lucía");
  const field = document.querySelector("textarea");
  await act(async()=>{field.focus(); field.setSelectionRange(4,4);});
  await ui.click(document.querySelector(".composer-plus"));
  await ui.click([...document.querySelectorAll(".tray-categories button")].find(el=>el.textContent.includes("Emoji")));
  await ui.click(document.querySelector(".tray-handle"));
  assert.equal(document.querySelector(".composer-tray").dataset.expanded, "true");
  await ui.click(document.querySelector('.tray-emoji [aria-label="Insert 💚"]'));
  await act(async()=>new Promise(done=>window.requestAnimationFrame(done)));
  assert.equal(document.querySelector(".composer-tray"), null);
  assert.equal(field.value,"Hola💚, Lucía");
  assert.equal(field.selectionStart,6);
});

test("a completed PDF stays with its contact and channel for the inbox visit", async t => {
  const ui = await fixture(t);
  await ui.write("¿Te queda bien mañana a las diez?");
  await ui.attach("resumen-A.pdf");
  await ui.choose("Mateo");
  assert.deepEqual(ui.files(), []);
  await ui.write("See you tomorrow");
  await ui.attach("resumen-B.pdf");
  await ui.choose("Lucía");
  assert.deepEqual(ui.files(), ["Remove resumen-A.pdf"]);
  assert.equal(document.querySelector("textarea").value, "¿Te queda bien mañana a las diez?");
  await ui.channel("email");
  assert.deepEqual(ui.files(), []);
  await ui.attach("mail.pdf");
  await ui.channel("sms");
  assert.deepEqual(ui.files(), ["Remove resumen-A.pdf"]);
  await ui.choose("Mateo");
  assert.deepEqual(ui.files(), ["Remove resumen-B.pdf"]);
  assert.equal(document.querySelector("textarea").value, "See you tomorrow");
});

test("a delayed send clears only the submitting contact's PDF", async t => {
  let finish;
  const ui = await fixture(t, {send: () => new Promise(resolve => { finish = resolve; })});
  await ui.write("Original");
  await ui.attach("resumen-A.pdf");
  await ui.click(document.querySelector(".send-message"));
  assert.equal(ui.sent.length, 1);
  assert.equal(ui.sent[0].to, contacts[0].phone);
  assert.deepEqual(ui.sent[0].mediaUrls, ["https://crm.test/media/resumen-A.pdf"]);
  await ui.choose("Mateo");
  await ui.write("My own draft");
  await ui.attach("resumen-B.pdf");
  await act(async () => finish(Response.json({message: {id: "SM1", status: "queued", body: "Original",
    from: "+18185550199", to: contacts[0].phone, direction: "outbound", sentAt: new Date().toISOString()}})));
  assert.deepEqual(ui.files(), ["Remove resumen-B.pdf"]);
  assert.equal(document.querySelector("textarea").value, "My own draft");
  await ui.choose("Lucía");
  assert.deepEqual(ui.files(), []);
  assert.equal(document.querySelector("textarea").value, "");
});
