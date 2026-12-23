// Finds the interface text in the CRM's components and routes it through the chosen language at build time.
// Source files keep plain English; `scripts/ui-text.mjs` lists the phrases that a language still needs.
import ts from "typescript";
import MagicString from "magic-string";

export const COMPONENTS = /\/app\/(?:components\/.+|CRMClient|dashboard\/archon\/PrivateWorkspace)\.tsx$/;
const TEXT_ATTRIBUTES = new Set(["placeholder", "title", "aria-label", "aria-description", "aria-valuetext", "aria-roledescription", "alt"]);
/** Extra text props on our own components, only when written as plain text. */
const COMPONENT_PROPS = new Set([...TEXT_ATTRIBUTES, "label", "hint", "description", "heading", "subtitle", "caption", "detail", "note", "empty", "emptyLabel", "actionLabel", "confirmLabel", "cancelLabel", "eyebrow", "intro", "help"]);
/** Values that hold our own wording (menus, states, notices) even though the code passes them around. */
const OWN_WORDS = { has: name => /(?:label|status|notice|error|hint|stage|outcome|reason|detail|description|heading|blurb|subtitle|tagline|caption|help|empty|title|warning|summary|state|priority|level|seats|result|message|role|lastContact|product|source|provider|callerId|badge|meta|cta)$/i.test(name) };
const NOTICES = /(status|notice|error|warning|result|message|reason|detail|describe\w*|text|hint|summary|meta)$/i;
const OWN_CALLS = /(?:label|describe\w*|reason|hint|text|meta|modeName|summary|status|title|notice)$/i;
/** x.charAt(0)+x.slice(1).toLowerCase(), used to soften our own capital-letter labels. */
const CAPITALISED = /^(\w+(?:\.\w+)*)\.charAt\(0\)\s*\+\s*\1\.slice\(1\)\.toLowerCase\(\)$/;
const LOCAL_DATES = /^toLocale(?:Date|Time)?String$/;
const NOTICE_SETTERS = /^(?:set|show|push|report|announce|on)\w*(?:Status|Notice|Error|Toast|Feedback|Warning|Announcement|Result|Note|Message)$|^(?:notify|toast|announce|Error|TypeError)$/;
const NO_TEXT = new Set(["code", "pre", "kbd", "style", "script", "textarea", "samp"]);
const STRING_ONLY = new Set(["option", "title", "optgroup"]);

const hasWords = value => /[A-Za-z]{2}/.test(value.replace(/\{\d+\}/g, "").replace(/https?:\S+/g, "")) && !/^(?:s|es|ies|y)$/.test(value.trim());
const squash = value => value.replace(/\s+/g, " ").trim();

/** JSX drops line breaks and indentation around text the same way React does. */
function jsxText(raw) {
  const lines = raw.split(/\r\n|\n|\r/);
  let last = 0;
  lines.forEach((line, i) => { if (/[^ \t]/.test(line)) last = i; });
  let out = "";
  lines.forEach((line, i) => {
    let text = line.replace(/\t/g, " ");
    if (i) text = text.replace(/^ +/, "");
    if (i !== lines.length - 1) text = text.replace(/ +$/, "");
    if (text) out += i === last ? text : text + " ";
  });
  return out.replace(/&(#x?[\da-f]+|\w+);/gi, (all, name) => {
    if (name[0] === "#") return String.fromCodePoint(name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
    return { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: "\u00a0", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", mdash: "—", ndash: "–", middot: "·", hellip: "…", times: "×", rarr: "→", larr: "←", copy: "©" }[name] ?? all;
  });
}

/**
 * @param {string} code
 * @param {string} file
 * @param {string} runtime import path of app/lib/ui-text
 */
export function translateSource(code, file, runtime = "ui-text") {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out = new MagicString(code), found = new Map(), hooks = new Set(), memos = new Set();
  let used = false;
  const start = node => node.getStart(source);
  const add = (key, kind) => { if (!found.has(key) || kind === "text") found.set(key, kind); };

  const isComponent = fn => {
    if (!fn.body) return false;
    let name = fn.name?.text;
    if (!name) {
      let parent = fn.parent;
      while (ts.isParenthesizedExpression(parent) || (ts.isCallExpression(parent) && /(?:^|\.)(?:memo|forwardRef)$/.test(parent.expression.getText(source)))) parent = parent.parent;
      if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) name = parent.name.text;
      else if (ts.isExportAssignment(parent)) name = "Default";
    }
    if (!name || !/^[A-Z]/.test(name)) return false;
    let jsx = false;
    const look = node => { if (jsx) return; if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) jsx = true; else ts.forEachChild(node, look); };
    look(fn.body);
    return jsx;
  };
  /** The name that translates at this point: the component's own (re-renders on a language change) or the shared one. */
  const translator = node => {
    used = true;
    let inside = node;
    for (let at = node.parent; at; inside = at, at = at.parent) {
      if (ts.isCallExpression(at) && /^(?:React\.)?(?:useMemo|useCallback)$/.test(at.expression.getText(source)) && inside === at.arguments[0] && at.arguments[1] && ts.isArrayLiteralExpression(at.arguments[1])) memos.add(at.arguments[1]);
      if ((ts.isFunctionDeclaration(at) || ts.isFunctionExpression(at) || ts.isArrowFunction(at)) && inside === at.body && isComponent(at)) { hooks.add(at); return "__t"; }
    }
    return "__uiText";
  };

  const template = node => {
    // `Call ${name}` and "Call "+name become "Call {0}" with the value passed separately.
    const parts = [];
    const flat = part => {
      if (ts.isStringLiteralLike(part)) parts.push(part.text);
      else if (ts.isTemplateExpression(part)) { parts.push(part.head.text); for (const span of part.templateSpans) { parts.push(span.expression); parts.push(span.literal.text); } }
      else if (ts.isParenthesizedExpression(part) && joins(part.expression)) flat(part.expression);
      else if (joins(part)) { flat(part.left); flat(part.right); }
      else parts.push(part);
    };
    flat(node);
    let key = ""; const values = [];
    for (const part of parts) { if (typeof part === "string") key += part; else { key += `{${values.length}}`; values.push(part); } }
    return { key, values };
  };
  const joins = node => ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken && [node.left, node.right].some(side => ts.isStringLiteralLike(side) || ts.isTemplateExpression(side) || joins(side));
  const spaced = key => { const text = squash(key); return text ? [key.slice(0, key.indexOf(text[0])), text, key.match(/\s*$/)[0]] : [key, "", ""]; };
  const quote = value => JSON.stringify(value);

  /** Rewrites the places in an expression whose value is shown as it is. */
  function value(node, dynamic, kind = "text") {
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return value(node.expression, dynamic, kind);
    if (ts.isConditionalExpression(node)) { value(node.whenTrue, dynamic, kind); value(node.whenFalse, dynamic, kind); return; }
    if (ts.isBinaryExpression(node) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind)) { value(node.left, dynamic, kind); value(node.right, dynamic, kind); return; }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return value(node.right, dynamic, kind);
    if (ts.isStringLiteralLike(node)) {
      if (!hasWords(node.text)) return;
      const [before, key, after] = spaced(node.text);
      add(key, kind);
      const call = `${translator(node)}(${quote(key)})`;
      out.overwrite(start(node), node.end, before || after ? `(${quote(before)}+${call}+${quote(after)})` : call);
      return;
    }
    if (ts.isTemplateExpression(node) || joins(node)) {
      const { key, values } = template(node), text = squash(key);
      if (!hasWords(text)) { values.forEach(part => value(part, dynamic, kind)); return; }
      const [before, , after] = spaced(key);
      add(text, kind);
      const t = translator(node);
      let at = start(node);
      values.forEach((part, i) => {
        const lead = i ? "),(" : `(${quote(before)}+${t}(${quote(text)},(`;
        if (at < start(part)) out.overwrite(at, start(part), lead); else out.appendRight(at, lead);
        at = part.end;
        value(part, dynamic, kind);
      });
      if (at < node.end) out.overwrite(at, node.end, `))+${quote(after)})`); else out.appendLeft(at, `))+${quote(after)})`);
      return;
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && LOCAL_DATES.test(node.expression.name.text)) {
      // Dates and numbers on screen follow the chosen language; saved ones are left as they are.
      const first = node.arguments[0], t = translator(node);
      if (!first) out.appendLeft(node.end - 1, `${t}.locale`);
      else if (["[]", "undefined", '"en-US"', "'en-US'"].includes(first.getText(source))) out.overwrite(start(first), first.end, `${t}.locale`);
      return;
    }
    if (!dynamic) return;
    const name = ts.isIdentifier(node) ? node.text : ts.isPropertyAccessExpression(node) ? node.name.text : "";
    const called = ts.isCallExpression(node) ? (ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : node.expression.getText(source)) : "";
    if (ts.isElementAccessExpression(node) || (dynamic === "option" && name) || /\b(?:plan|colorPalettes\[\w+\])\.name(?:\.toUpperCase\(\))?$/.test(node.getText(source)) || CAPITALISED.test(node.getText(source)) || (name && OWN_WORDS.has(name)) || (called && called !== "t" && OWN_CALLS.test(called))) {
      const notice = NOTICES.test(name || called);
      out.appendRight(start(node), `${translator(node)}.${notice ? "n" : "d"}(`);
      out.appendLeft(node.end, ")");
    }
  }

  function children(node) {
    const tag = ts.isJsxElement(node) ? node.openingElement.tagName.getText(source) : "";
    if (NO_TEXT.has(tag)) return;
    if (ts.isJsxElement(node) && node.openingElement.attributes.properties.some(p => ts.isJsxAttribute(p) && p.name.getText(source) === "translate")) return;
    const kids = node.children.map(child => {
      if (ts.isJsxText(child)) return { child, text: jsxText(child.text) };
      if (ts.isJsxExpression(child) && child.expression && !child.dotDotDotToken) {
        if (ts.isStringLiteralLike(child.expression)) return { child, text: child.expression.text };
        let jsx = false;
        const look = at => { if (jsx) return; if (ts.isJsxElement(at) || ts.isJsxSelfClosingElement(at) || ts.isJsxFragment(at)) jsx = true; else if (!ts.isFunctionLike(at) || true) ts.forEachChild(at, look); };
        look(child.expression);
        return { child, expression: child.expression, jsx };
      }
      return { child, stop: true };
    });
    if (tag === "option" && ts.isJsxElement(node)) {
      // An <option> without a value saves its own text, so the English stays the saved value.
      const props = node.openingElement.attributes.properties;
      if (!props.some(p => ts.isJsxSpreadAttribute(p) || p.name.getText(source) === "value") && !kids.some(k => k.stop || k.jsx)) {
        const original = kids.map(k => k.expression ? `(${k.expression.getText(source)})` : quote(k.text)).join("+");
        out.appendLeft(node.openingElement.tagName.end, ` value={${kids.length === 1 ? original : `""+${original}`}}`);
      }
    }
    let run = [];
    const flush = () => {
      const items = run; run = [];
      const first = items.findIndex(k => k.expression || k.text), kept = items.slice(Math.max(first, 0));
      if (!kept.some(k => k.text && hasWords(k.text))) { kept.forEach(k => { if (k.expression) value(k.expression, tag === "option" ? "option" : true); }); return; }
      let key = "", count = 0;
      for (const k of kept) key += k.expression ? `{${count++}}` : k.text;
      const text = squash(key), [before, , after] = spaced(key);
      add(text, "text");
      const t = translator(node), string = !count || STRING_ONLY.has(tag);
      const open = `{${before ? `${quote(before)}}{` : ""}${string ? t : `${t}.j`}(${quote(text)}`, close = `)}${after ? `{${quote(after)}}` : ""}`;
      let opened = false;
      kept.forEach((k, i) => {
        const last = i === kept.length - 1, from = ts.isJsxText(k.child) ? k.child.pos : start(k.child), to = k.child.end;
        if (k.expression) {
          out.overwrite(from, start(k.expression), `${opened ? "" : open},(`);
          out.overwrite(k.expression.end, to, `)${last ? close : ""}`);
          value(k.expression, true);
        } else {
          const text = `${opened ? "" : open}${last ? close : ""}`;
          if (text) out.overwrite(from, to, text); else if (to > from) out.remove(from, to);
        }
        opened = true;
      });
    };
    for (const k of kids) {
      if (k.stop || k.jsx) { flush(); if (k.jsx) value(k.expression, true); }
      else run.push(k);
    }
    flush();
  }

  function visit(node) {
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) children(node);
    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(source), host = /^[a-z]/.test(node.parent.parent.tagName.getText(source));
      if (TEXT_ATTRIBUTES.has(name) || (!host && COMPONENT_PROPS.has(name)) || (name === "label" && host)) {
        if (ts.isStringLiteral(node.initializer)) {
          const text = squash(jsxText(node.initializer.text));
          if (hasWords(text)) { add(text, "text"); out.overwrite(start(node.initializer), node.initializer.end, `{${translator(node)}(${quote(text)})}`); }
        } else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) value(node.initializer.expression, host || TEXT_ATTRIBUTES.has(name));
      }
    }
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const callee = node.expression.getText(source), first = node.arguments?.[0];
      if (first && /^(?:window\.)?(?:confirm|alert|prompt)$/.test(callee)) value(first, true);
      else if (first && NOTICE_SETTERS.test(callee.split(".").pop())) collect(first);
      else if (first && /^(?:t|translate)$/.test(callee)) collect(first, "text");
    }
    // Menus and lists keep their wording in data; it is translated where it's shown.
    if (ts.isPropertyAssignment(node) && OWN_WORDS.has(node.name.getText(source))) collect(node.initializer, "word");
    if (ts.isArrayLiteralExpression(node)) for (const item of node.elements) if (ts.isStringLiteralLike(item) && /^[A-Z][a-z]/.test(item.text)) collect(item, "word");
    if (ts.isPropertyAssignment(node) && ts.isStringLiteralLike(node.initializer) && /^[A-Z][a-z]/.test(node.initializer.text)) collect(node.initializer, "word");
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && OWN_WORDS.has(node.name.text)) collect(node.initializer, "word");
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left) && OWN_WORDS.has(node.left.text)) collect(node.right, "word");
    if ((ts.isReturnStatement(node) || ts.isArrowFunction(node)) && (node.expression ?? node.body)) {
      let at = node; while (at && !(ts.isFunctionLike(at))) at = at.parent;
      const name = at?.name?.text ?? (at && ts.isVariableDeclaration(at.parent) && ts.isIdentifier(at.parent.name) ? at.parent.name.text : "");
      if (OWN_CALLS.test(name)) collect(node.expression ?? node.body, "word");
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(source);
      if (/^(?:useState|choice|field|input|select|text|number|check|row|toggle|option|item|serviceNotice)$/.test(callee)) for (const part of node.arguments) if (ts.isStringLiteralLike(part) && /^[A-Z][a-z]/.test(part.text)) collect(part, "word");
    }
    ts.forEachChild(node, visit);
  }
  /** Notices stay English in the code's state and are translated where they are shown. */
  function collect(node, kind = "notice") {
    if (ts.isConditionalExpression(node)) { collect(node.whenTrue, kind); collect(node.whenFalse, kind); }
    else if (ts.isBinaryExpression(node) && !joins(node)) { collect(node.left, kind); collect(node.right, kind); }
    else if (ts.isParenthesizedExpression(node)) collect(node.expression, kind);
    else if (ts.isStringLiteralLike(node) && hasWords(node.text)) add(squash(node.text), kind);
    else if (ts.isTemplateExpression(node) || joins(node)) { const key = squash(template(node).key); if (hasWords(key)) add(key, kind); }
  }
  visit(source);

  for (const list of memos) { const items = list.elements; if (items.length) out.appendLeft(items[items.length - 1].end, ",__t"); else out.appendLeft(list.end - 1, "__t"); }
  for (const fn of hooks) {
    if (ts.isBlock(fn.body)) out.appendRight(start(fn.body) + 1, "const __t=__useUiText();");
    else { out.prependRight(start(fn.body), "{const __t=__useUiText();return ("); out.appendLeft(fn.body.end, ")}"); }
  }
  if (used) out.append(`\nimport {uiText as __uiText,useUiText as __useUiText} from ${quote(runtime)};\n`);
  return { code: out.toString(), map: used ? out.generateMap({ source: file, includeContent: true, hires: "boundary" }) : null, phrases: found, used };
}

/** Vite plugin: server components are left alone, because the language is chosen in the browser. */
export function uiText(root = process.cwd()) {
  const runtime = `${root.replaceAll("\\", "/").replace(/\/$/, "")}/app/lib/ui-text.ts`;
  return {
    name: "pacifica-ui-text",
    enforce: "pre",
    transform(code, id) {
      const file = id.split("?")[0].replaceAll("\\", "/");
      if (this.environment?.name === "rsc" || !COMPONENTS.test(file) || file.endsWith("/LanguageProvider.tsx")) return null;
      const result = translateSource(code, file, runtime);
      return result.used ? { code: result.code, map: result.map } : null;
    },
  };
}
