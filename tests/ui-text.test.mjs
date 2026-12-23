import assert from "node:assert/strict";
import test from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import {createElement} from "react";
import {translateSource} from "../build/ui-text.mjs";
import {english,loadPack,textFor} from "../app/lib/ui-text.ts";
import es from "../app/lib/ui-text/es.ts";
import zh from "../app/lib/ui-text/zh.ts";

const build = code => translateSource(code, "/app/components/X.tsx").code;

test("interface text is translated, and names or messages from customers never are", () => {
  const out = build(`export function Row({lead}){return <p title={"Call "+lead.name}>Next step <b>{lead.name}</b><i>{lead.body}</i></p>}`);
  assert.match(out, /const __t=__useUiText\(\)/);
  assert.match(out, /__t\("Next step"\)/);
  assert.match(out, /__t\("Call \{0\}",\(lead\.name\)\)/);
  assert.match(out, /<b>\{lead\.name\}<\/b><i>\{lead\.body\}<\/i>/);
});

test("saved values stay in English: options, comparisons and state", () => {
  const out = build(`export function Pick({stage,setStatus}){if(stage==="Quoted")setStatus("Saved it");return <select><option>Quoted</option><option value="x">Won</option></select>}`);
  assert.match(out, /stage==="Quoted"/);
  assert.match(out, /setStatus\("Saved it"\)/);
  assert.match(out, /<option value=\{"Quoted"\}>\{__t\("Quoted"\)\}<\/option>/);
});

test("English reads exactly as before", () => {
  assert.equal(english("Call {0}", "Ana"), "Call Ana");
  assert.equal(renderToStaticMarkup(createElement("p", null, english.j("{0} of {1} left", 2, createElement("b", null, 5)))), "<p>2 of <b>5</b> left</p>");
  assert.equal(english.n("Saved 3"), "Saved 3");
  assert.equal(english.locale, undefined);
});

test("Chinese covers words, filled-in notices and dates, and leaves unknown text alone", async () => {
  await loadPack("zh");
  const t = textFor("zh");
  assert.equal(t("Contacts"), "联系人");
  assert.equal(t("Call {0}", "Ana"), "拨打 Ana");
  assert.equal(t.n("Text submitted for Ana Ruiz; awaiting delivery"), "已提交发给 Ana Ruiz 的短信，等待送达");
  assert.equal(t.d("Ana Ruiz"), "Ana Ruiz");
  assert.equal(new Date(2026, 11, 3).toLocaleDateString(t.locale, {month: "short", day: "numeric"}), "12月3日");
});

test("Spanish adds to the shared phrases and keeps US dates and amounts", async () => {
  await loadPack("es");
  const t = textFor("es");
  assert.equal(t("Contacts"), "Contactos");
  assert.equal(t("Call {0}", "Ana"), "Llamar a Ana");
  assert.equal(t.n("Text submitted for Ana Ruiz; awaiting delivery"), "Texto enviado para Ana Ruiz; esperando la entrega");
  assert.equal(t.d("Ana Ruiz"), "Ana Ruiz");
  assert.equal((1234.5).toLocaleString(t.locale, {style: "currency", currency: "USD"}), "$1,234.50");
});

test("every phrase only uses values its English has", () => {
  for (const [key, text] of [...Object.entries(es), ...Object.entries(zh)]) {
    const known = new Set(key.match(/\{\d+\}/g));
    for (const value of text.match(/\{\d+\}/g) ?? []) assert.ok(known.has(value), key);
    assert.ok(text.trim(), key);
  }
});
