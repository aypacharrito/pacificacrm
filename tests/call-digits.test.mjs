import test from 'node:test';
import assert from 'node:assert/strict';
import {createCallDigitQueue} from '../app/lib/call-digits.ts';

function harness(){
 const queue=createCallDigitQueue(),sent=[],errors=[];
 let state='open';
 const call={status:()=>state,sendDigits:digit=>sent.push(digit)};
 const feedback={onSent(){},onError:message=>errors.push(message)};
 return {queue,sent,errors,call,feedback,setState:value=>state=value};
}
test('quick 5 then 7 reach the same connected call without replacing the tone buffer',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const h=harness();h.queue.send(h.call,'5',h.feedback);h.queue.send(h.call,'7',h.feedback);
 assert.deepEqual(h.sent,['5']);t.mock.timers.tick(299);assert.deepEqual(h.sent,['5']);
 t.mock.timers.tick(1);assert.deepEqual(h.sent,['5','7']);h.queue.clear();
});
test('pasted touch tones keep numbers, star and pound in order',t=>{
 t.mock.timers.enable({apis:['setTimeout']});const h=harness();h.queue.send(h.call,'57*#',h.feedback);
 for(let i=0;i<3;i++)t.mock.timers.tick(300);
 assert.deepEqual(h.sent,['5','7','*','#']);h.queue.clear();
});
test('invalid input and digits before answer are rejected instead of silently lost',()=>{
 const h=harness();h.setState('connecting');assert.equal(h.queue.send(h.call,'5',h.feedback),false);
 h.setState('open');assert.equal(h.queue.send(h.call,'5a7',h.feedback),false);
 assert.deepEqual(h.sent,[]);assert.equal(h.errors.length,2);
});
test('disconnect and cleanup cannot carry queued digits into the next call',t=>{
 t.mock.timers.enable({apis:['setTimeout']});const h=harness();h.queue.send(h.call,'57',h.feedback);
 h.setState('closed');t.mock.timers.tick(300);assert.deepEqual(h.sent,['5']);assert.equal(h.errors.length,1);
 h.queue.clear();h.setState('open');const next=[];h.queue.send({status:()=> 'open',sendDigits:digit=>next.push(digit)},'9',h.feedback);
 t.mock.timers.tick(900);assert.deepEqual(next,['9']);h.queue.clear();
});
test('a transport failure stops the remainder and reports a retryable error',t=>{
 t.mock.timers.enable({apis:['setTimeout']});const h=harness();h.call.sendDigits=()=>{throw new Error('transport')};
 h.queue.send(h.call,'57',h.feedback);t.mock.timers.tick(1000);assert.equal(h.errors.length,1);assert.deepEqual(h.sent,[]);
});

test("keypad reads the top-row digits and the number pad, with Num Lock on or off", async () => {
  const { keypadCharFromKey } = await import("../app/lib/call-digits.ts");
  assert.equal(keypadCharFromKey("7", "Digit7"), "7");
  assert.equal(keypadCharFromKey("7", "Numpad7"), "7");
  assert.equal(keypadCharFromKey("Home", "Numpad7"), "7");
  assert.equal(keypadCharFromKey("Insert", "Numpad0"), "0");
  assert.equal(keypadCharFromKey("*", "NumpadMultiply"), "*");
  assert.equal(keypadCharFromKey("#", "Digit3"), "#");
  assert.equal(keypadCharFromKey("+", "NumpadAdd"), "+");
  assert.equal(keypadCharFromKey("a", "KeyA"), null);
  assert.equal(keypadCharFromKey(".", "NumpadDecimal"), null);
});

test("keypad leaves keys alone while a text field, select or editor has focus", async () => {
  const { isTypingTarget } = await import("../app/lib/call-digits.ts");
  assert.equal(isTypingTarget(null), false);
  assert.equal(isTypingTarget({ tagName: "BODY" }), false);
  assert.equal(isTypingTarget({ tagName: "BUTTON" }), false);
  assert.equal(isTypingTarget({ tagName: "INPUT", type: "checkbox" }), false);
  assert.equal(isTypingTarget({ tagName: "INPUT", type: "text" }), true);
  assert.equal(isTypingTarget({ tagName: "INPUT", type: "tel" }), true);
  assert.equal(isTypingTarget({ tagName: "TEXTAREA" }), true);
  assert.equal(isTypingTarget({ tagName: "SELECT" }), true);
  assert.equal(isTypingTarget({ tagName: "DIV", isContentEditable: true }), true);
});
