import assert from 'node:assert/strict';
import test from 'node:test';
import {openOnPress} from '../../app/lib/open-on-press.ts';

const row={},other={};
const down=(target,extra={})=>({currentTarget:target,pointerType:'mouse',button:0,ctrlKey:false,...extra});

test('a mouse opens a row once, on the way down',()=>{
  let opens=0;const events=openOnPress(()=>opens++);
  events.onPointerDown(down(row));assert.equal(opens,1);
  events.onClick({currentTarget:row});assert.equal(opens,1);
  events.onClick({currentTarget:row});assert.equal(opens,2,'a later keyboard click opens again');
});

test('touch, right click and the keyboard wait for the click',()=>{
  let opens=0;const events=openOnPress(()=>opens++);
  events.onPointerDown(down(row,{pointerType:'touch'}));events.onPointerDown(down(row,{button:2}));events.onPointerDown(down(row,{ctrlKey:true}));
  assert.equal(opens,0);
  events.onClick({currentTarget:row});assert.equal(opens,1);
});

test('a press on one row never swallows the click on another',()=>{
  let opens=0;const events=openOnPress(()=>opens++);
  events.onPointerDown(down(row));events.onClick({currentTarget:other});
  assert.equal(opens,2);
});
