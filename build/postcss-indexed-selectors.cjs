// Browsers file each style rule under the class, id or tag its selector ends in, and only try it on
// elements that have that. A selector ending in a list, such as `.card :is(.name, .phone)`, can't be filed,
// so it is tried on every element of every page. This splits those into one selector per item. Each result
// matches the same elements with the same specificity, so nothing looks different; pages just style faster.

/** Split on a character test, ignoring anything inside brackets, quotes or escapes. */
function split(text, test) {
  const parts = [];
  let depth = 0, quote = "", part = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "\\") {part += char + (text[++i] ?? ""); continue;}
    if (quote) {if (char === quote) quote = ""; part += char; continue;}
    if (char === '"' || char === "'") {quote = char; part += char; continue;}
    if (char === "(" || char === "[") depth++;
    if (char === ")" || char === "]") depth--;
    if (!depth && test(char)) {parts.push(part); part = ""; continue;}
    part += char;
  }
  return [...parts, part];
}
const commas = text => split(text, char => char === ",").map(item => item.trim());
const lastCompound = selector => split(selector.trim(), char => /[\s>+~]/.test(char)).at(-1);

const NAME = "-?[a-zA-Z_][\\w-]*";
const TOKEN = new RegExp(`(#${NAME})|(\\.${NAME})|(\\[[^\\]]*\\])|(${NAME})|(\\*)|([\\s>+~]+)`, "y");
/** Specificity of a selector without pseudo-classes, or null when it has anything this doesn't read. */
function specificity(selector) {
  let ids = 0, classes = 0, types = 0;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < selector.length) {
    const match = TOKEN.exec(selector);
    if (!match) return null;
    if (match[1]) ids++;
    else if (match[2] || match[3]) classes++;
    else if (match[4]) types++;
  }
  return `${ids},${classes},${types}`;
}
/** What the browser would file this selector under. */
function key(selector) {
  const compound = lastCompound(selector);
  if (/[\\"'(]/.test(compound.replace(/\[[^\]]*\]/g, ""))) return null;
  const plain = compound.replace(/\[[^\]]*\]/g, "").replace(/::?[\w-]+/g, "");
  return plain.match(new RegExp(`#${NAME}`))?.[0] ?? plain.match(new RegExp(`\\.${NAME}`))?.[0]
    ?? plain.match(new RegExp(`^${NAME}`))?.[0] ?? compound.match(/\[[^\]]*\]/)?.[0] ?? null;
}

function indexed(selector) {
  const end = lastCompound(selector);
  const open = end.match(/^:(is|where)\(/);
  if (!open || selector.includes("&")) return [selector];
  const start = selector.length - end.length;
  let depth = 0, close = 0;
  for (; close < end.length; close++) {
    if (end[close] === "(") depth++;
    if (end[close] === ")" && !--depth) break;
  }
  const rest = end.slice(close + 1), list = end.slice(open[0].length, close), items = commas(list);
  // `:is(a, b).open` is already filed under .open.
  if (items.length < 2 || /[.#]/.test(rest.replace(/\([^)]*\)/g, ""))) return [selector];
  const keys = items.map(key);
  if (keys.includes(null)) return [selector];
  const before = selector.slice(0, start);
  // :is() takes the specificity of its strongest item, so items may only stand alone when they are all equal.
  const weights = new Set(items.map(specificity));
  if (open[1] === "where" || (weights.size === 1 && !weights.has(null)))
    return items.map(item => `${before}:${open[1]}(${item})${rest}`);
  return [...new Set(keys)].map(name => `${before}:where(${name}):is(${list})${rest}`);
}

const indexSelector = selector => commas(selector).flatMap(indexed).join(",");

const plugin = () => ({
  postcssPlugin: "pacifica-indexed-selectors",
  OnceExit(root) {
    root.walkRules(rule => {
      if (rule.parent?.type === "rule" || /keyframes$/i.test(rule.parent?.name ?? "")) return;
      if (!/:(is|where)\(/.test(rule.selector)) return;
      const next = indexSelector(rule.selector);
      if (next !== commas(rule.selector).join(",")) rule.selector = next;
    });
  },
});
plugin.postcss = true;
module.exports = plugin;
module.exports.indexSelector = indexSelector;
