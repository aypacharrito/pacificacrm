import test from 'node:test';import assert from 'node:assert/strict';
import {GET as archived} from '../../app/api/message-media/[token]/route.ts';
import {archiveMessageFiles} from '../../app/lib/message-media-archive.ts';
import {POST as upload} from '../../app/api/message-media/route.ts';
import {POST as send} from '../../app/api/phone/messages/route.ts';
const token='a'.repeat(64);
process.env.TELNYX_API_KEY='test';
test('email file history survives public link expiry and is isolated by workspace',async()=>{
 global.mediaStorage=new Map();const record={workspaceId:'owner',name:'quote.pdf',type:'application/pdf',size:4,base64:Buffer.from('test').toString('base64'),expiresAt:Date.now()+10000};global.mediaStorage.set(`pacifica:message-media:v1:${token}`,JSON.stringify(record));
 const files=await archiveMessageFiles('owner',[{path:`https://example.test/api/message-media/${token}`,filename:'quote.pdf',contentType:'application/pdf'}],'https://example.test');assert.match(files[0].url,/history=1/);
 global.mediaStorage.delete(`pacifica:message-media:v1:${token}`);
 const request=new Request(`https://example.test${files[0].url}`),context={params:Promise.resolve({token})};
 assert.equal((await archived(request,context)).status,200);
 global.mediaAccess={allowed:true,userId:'other'};assert.equal((await archived(request,context)).status,404);global.mediaAccess=undefined;
 await assert.rejects(()=>archiveMessageFiles('other',[{path:`https://example.test/api/message-media/${token}`,filename:'quote.pdf',contentType:'application/pdf'}],'https://example.test'));
});
test('voice upload sends an audio-only MMS after explicit Send, archives playback and still blocks opt-outs',async()=>{
 global.mediaStorage=new Map();global.mediaSent=[];global.mediaAccess={allowed:true,userId:'owner',email:'owner@example.test'};global.mediaWorkspace={leads:[{id:1,name:'Contact',phone:'8185550200',smsConsent:true,doNotCall:false}],profile:{}};
 const form=new FormData();form.append('file',new File([new Uint8Array([255,243,72,196])],'Voice-message.mp3',{type:'audio/mpeg'}));form.append('channel','sms');
 const uploaded=await upload(new Request('https://crm.test/api/message-media',{method:'POST',body:form}));assert.equal(uploaded.status,200);const {attachment}=await uploaded.json();assert.equal(attachment.type,'audio/mpeg');assert.equal(mediaSent.length,0);
 const submit=()=>send(new Request('https://crm.test/api/phone/messages',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({to:'8185550200',body:'',mediaUrls:[attachment.url],permissionDocumented:true,sendMode:'manual'})}));
 const sent=await submit();assert.equal(sent.status,200);const result=await sent.json();assert.equal(result.message.body,'');assert.match(result.message.attachments[0].url,/history=1/);assert.deepEqual(mediaSent[0].mediaUrls,[attachment.url]);assert.equal(mediaSent[0].body,'');
 mediaWorkspace.leads[0].smsOptOut=true;assert.equal((await submit()).status,403);assert.equal(mediaSent.length,1);
 const t=new URL(attachment.url).pathname.split('/').at(-1);mediaStorage.delete(`pacifica:message-media:v1:${t}`);const response=await archived(new Request('https://crm.test'+result.message.attachments[0].url,{headers:{range:'bytes=1-'}}),{params:Promise.resolve({token:t})});assert.equal(response.status,206);assert.match(response.headers.get('content-disposition'),/^inline/);
 const tooLarge=new FormData();tooLarge.append('file',new File([new Uint8Array(450001)],'audio.mp3',{type:'audio/mpeg'}));assert.equal((await upload(new Request('https://crm.test/api/message-media',{method:'POST',body:tooLarge}))).status,413);
 mediaAccess={allowed:true,userId:'other'};assert.equal((await archived(new Request('https://crm.test'+result.message.attachments[0].url),{params:Promise.resolve({token:t})})).status,404);mediaAccess=undefined;
});
