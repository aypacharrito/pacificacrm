import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import CoveCode from '../../app/components/CoveCode.tsx';
test('code stays selectable inert text, and Copy code preserves its exact content',async()=>{
 const code='<script>example()</script>\n    keepSpaces();',container=document.createElement('div'),root=createRoot(container);let copied;
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{copied=value}}});
 try{
  await act(async()=>root.render(React.createElement(CoveCode,{code})));
  assert.equal(container.querySelector('pre code').textContent,code);assert.equal(container.querySelector('script'),null);
  await act(async()=>container.querySelector('button').click());assert.equal(copied,code);assert.equal(container.querySelector('[role=status]').textContent,'Copied');
 }finally{await act(async()=>root.unmount());delete navigator.clipboard}
});
