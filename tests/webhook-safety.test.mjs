import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyTelnyxSignature} from '../app/lib/telnyx.ts';
import {appendCommunication} from '../app/lib/communications.ts';
import {selectInboundEmailWorkspace} from '../app/lib/inbound-email-routing.ts';
import {nextSmsDeliveryStatus,isSmsOptOutError} from '../app/lib/sms-delivery.ts';

test('Telnyx webhook signatures fail closed without a key, and only a fresh Ed25519 signature passes',async()=>{
  const keys=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
  const publicKey=Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64');
  const now=Date.parse('2026-12-14T00:00:00Z'),timestamp=String(now/1000),body='{"data":{}}';
  const signature=Buffer.from(await crypto.subtle.sign('Ed25519',keys.privateKey,new TextEncoder().encode(`${timestamp}|${body}`))).toString('base64');
  const headers=new Headers({'telnyx-signature-ed25519':signature,'telnyx-timestamp':timestamp});
  assert.equal(await verifyTelnyxSignature(body,headers,'',now),false);
  assert.equal(await verifyTelnyxSignature(body,headers,publicKey,now),true);
  assert.equal(await verifyTelnyxSignature(body+' ',headers,publicKey,now),false);
  assert.equal(await verifyTelnyxSignature(body,headers,publicKey,now+600_000),false);
});

test('a retried communication is stored once without erasing its delivered status',()=>{
  const message={id:'one',providerId:'msg-one',provider:'telnyx',channel:'sms',direction:'outbound',body:'Hello',status:'delivered',sentAt:'2026-09-17'};
  const result=appendCommunication([message],{...message,id:'two',status:'queued'});
  assert.equal(result.length,1);assert.equal(result[0].status,'delivered');
});

test('email routing never falls back from a missing tenant to another agency',()=>{
  const records=['agency-a','agency-b'].map(workspaceId=>({workspaceId,workspace:{leads:[{id:1,email:'person@example.com'}]}}));
  assert.equal(selectInboundEmailWorkspace(records,'missing','person@example.com'),undefined);
  assert.equal(selectInboundEmailWorkspace(records,'','person@example.com'),undefined);
  assert.equal(selectInboundEmailWorkspace(records,'agency-b','person@example.com').workspaceId,'agency-b');
  assert.equal(selectInboundEmailWorkspace(records.slice(0,1),'','person@example.com').workspaceId,'agency-a');
});

test('out-of-order SMS callbacks cannot undo terminal delivery states',()=>{
  assert.equal(nextSmsDeliveryStatus('delivered','queued'),'delivered');
  assert.equal(nextSmsDeliveryStatus('failed','sending'),'failed');
  assert.equal(nextSmsDeliveryStatus('sent','delivered'),'delivered');
  assert.equal(nextSmsDeliveryStatus('delivered','unknown'),'delivered');
  assert.equal(isSmsOptOutError('40300'),true);assert.equal(isSmsOptOutError('40008'),false);
});
