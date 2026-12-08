import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import postcss from 'postcss';
const {JSDOM}=createRequire(process.env.PACIFICA_UI_TEST_PACKAGE||new URL('../package.json',import.meta.url))('jsdom');

test('Cove page is excluded from the legacy glass frame and mobile dialog navigation rules',()=>{
  const dom=new JSDOM('<html data-theme="light"><body><main class="app-shell" data-pacifica-workspace data-view="cove"><section id="pacifica-assistant" data-cove-page></section><nav class="mobile-navigation"></nav></main></body></html>');
  const doc=dom.window.document, panel=doc.querySelector('section'), nav=doc.querySelector('nav');
  function selectors(file,property,value){
    const out=[];
    postcss.parse(readFileSync(new URL('../app/'+file,import.meta.url),'utf8')).walkRules(rule=>{
      if(rule.selector.includes('#pacifica-assistant')&&rule.nodes.some(n=>n.prop===property&&n.value.includes(value)))out.push(rule.selector);
    });
    return out;
  }
  const frames=selectors('apple-finish.css','border-radius','26px'), hidden=selectors('workspace-shell.css','visibility','hidden');
  assert.ok(frames.length);assert.ok(hidden.length);
  assert.equal(frames.some(s=>panel.matches(s)),false);
  assert.ok(hidden.every(s=>s.includes(':not([data-view="cove"])')));
  panel.removeAttribute('data-cove-page');
  assert.ok(frames.some(s=>panel.matches(s)));

  dom.window.close();
});
