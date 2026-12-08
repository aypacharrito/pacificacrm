import test from "node:test";
import assert from "node:assert/strict";
import React, {act} from "react";
import {createRoot} from "react-dom/client";
import {JSDOM} from "jsdom";
import LocalDraftProofreader from "../../app/components/LocalDraftProofreader.tsx";

test("a private suggestion requires review and a late result cannot enter a different conversation", async () => {
  const dom = new JSDOM('<section data-writing-scope="first"><textarea></textarea><div id="host"></div></section>');
  Object.assign(globalThis, {window:dom.window,document:dom.window.document,MutationObserver:dom.window.MutationObserver,IS_REACT_ACT_ENVIRONMENT:true});
  const root = createRoot(document.querySelector("#host"));
  const field = document.querySelector("textarea");
  field.value = "We has a call at 3.";
  let finish, applied, online = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {online++; throw Error("Unexpected network request");};
  dom.window.pacificaDesktop = {localWriting:{device:async()=>({model:"Qwen3.5 4B"}),proofread:()=>new Promise(resolve=>{finish=resolve;})}};
  const button = label => [...document.querySelectorAll("button")].find(item=>item.textContent === label);
  const click = async label => act(async()=>button(label).click());
  try {
    await act(async()=>root.render(React.createElement(LocalDraftProofreader,{target:field,language:"en",apply:(before,after)=>{applied={before,after};}})));
    await click("Fix grammar on this PC");
    await act(async()=>finish({text:"We have a call at 3.",model:"Qwen3.5 4B"}));
    assert.equal(field.value,"We has a call at 3."); assert.equal(applied,undefined);
    await click("Apply suggestion");
    assert.deepEqual(applied,{before:"We has a call at 3.",after:"We have a call at 3."});
    applied=undefined;
    await click("Fix grammar on this PC");
    await act(async()=>document.querySelector("section").setAttribute("data-writing-scope","second"));
    await act(async()=>finish({text:"Different contact",model:"Qwen3.5 4B"}));
    assert.equal(button("Apply suggestion"),undefined); assert.equal(applied,undefined);
    assert.equal(online,0);
    await click("Fix grammar on this PC");
    await act(async()=>{field.value="Newer text";field.dispatchEvent(new dom.window.Event("input"));});
    await act(async()=>finish({text:"Stale text",model:"Qwen3.5 4B"}));
    assert.equal(button("Apply suggestion"),undefined);
    assert.equal(field.value,"Newer text");
  } finally {globalThis.fetch=originalFetch;await act(async()=>root.unmount());dom.window.close();}
});
