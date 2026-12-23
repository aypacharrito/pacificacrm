import assert from "node:assert/strict";
import {test} from "node:test";
import {createRequire} from "node:module";
import postcss from "postcss";

const plugin = createRequire(import.meta.url)("../build/postcss-indexed-selectors.cjs");
const {indexSelector} = plugin;

test("a list at the end of a selector is split so the browser can file each part", () => {
  assert.equal(indexSelector(".page :is(.name, .phone):hover"), ".page :is(.name):hover,.page :is(.phone):hover");
  assert.equal(indexSelector(".page :where(b, .card i)"), ".page :where(b),.page :where(.card i)");
});
test("mixed lists keep the strength of their strongest item", () => {
  assert.equal(indexSelector(".page :is(h2, .name)::before"), ".page :where(h2):is(h2, .name)::before,.page :where(.name):is(h2, .name)::before");
});
test("selectors that are already filed, or that can't be read safely, are left alone", () => {
  for (const selector of [".page .name", "button:is(.a,.b)", ".page :is(.a,.b).open", ".page :is(.a)", ".page :is(:hover,.b)",
    ".page :is(*,.b)", "&:is(.a,.b)", ":is(.a,.b) *", '.page [title="a :is(.b,.c)"]']) assert.equal(indexSelector(selector), selector);
});
test("keyframes and nested rules are not touched", async () => {
  const css = "@keyframes a{from{top:0}to{top:1px}}.a{& :is(.b,.c){top:0}}@media print{.a :is(.b,.c){top:0}}";
  const result = await postcss([plugin()]).process(css, {from: undefined});
  assert.equal(result.css, "@keyframes a{from{top:0}to{top:1px}}.a{& :is(.b,.c){top:0}}@media print{.a :is(.b),.a :is(.c){top:0}}");
});
