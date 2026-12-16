import {createHash} from 'node:crypto';
import {connectedOwner,fail,json} from '../../../lib/connected/http';
import {isConnectedConfigured,seal,unseal} from '../../../lib/connected/store';
import {workspaceRedis} from '../../../lib/workspace-redis';
import {dayPT,issue,type Row} from '../../../lib/property-desk';
export const runtime='nodejs';

async function handle(req:Request){
 try{
  const owner=await connectedOwner(req);
  if(!isConnectedConfigured())return json({error:'Encrypted storage unavailable.'},503);
  const key='pacifica:properties:v1:'+createHash('sha256').update(JSON.stringify([owner.workspace,owner.member])).digest('hex');
  const raw=await workspaceRedis(['GET',key]);
  if(raw!==null&&typeof raw!=='string')throw Error();
  const rows=raw?unseal<Row[]>(raw,key):[];
  if(req.method==='GET')return json({rows});
  const body=await req.text();
  if(body.length>10000)return json({error:'Shorten the notes.'},413);
  const op=JSON.parse(body),d=op?.data;
  if(!d||typeof d!=='object'||Array.isArray(d)||Object.keys(d).length>46||
   Object.entries(d).some(([k,v])=>typeof v!=='string'||v.length>1500||k.length>60)||
   !['deal','buyer','settings'].includes(d.kind)||!Number.isSafeInteger(op.rev)||typeof op.id!=='string'||!/^[a-f0-9-]{36}$/.test(op.id))return json({error:'Invalid record.'},400);
  const old=rows.find(r=>r.id===op.id);
  if(old&&JSON.stringify(old.data)===JSON.stringify(d))return json({rows});
  if((old?.rev||0)!==op.rev||old&&old.data.kind!==d.kind)return json({error:'Record changed. Reopen the desk to get the latest version.'},409);
  if(!old&&rows.length>=1500)return json({error:'Storage full. Existing deals can still be updated.'},409);
  if(rows.some(r=>r.id!==op.id&&r.data.kind===d.kind&&(d.kind==='settings'||d.kind==='deal'&&
    (d.origin&&r.data.origin===d.origin||r.data.name.trim().toLowerCase()===d.name?.trim().toLowerCase()))))return json({error:'Already tracked. Open the saved record.'},409);
  const today=dayPT(),error=issue(d,rows,today);
  if(error)return json({error},400);
  if(d.attempt&&d.attempt!==old?.data.attempt&&(d.attempt!==today||d.noContact==='yes'))return json({error:'Check call restrictions and date.'},400);
  const summary=d.kind==='deal'?[today,d.stage,d.attempt===today?'Call logged':'',d.due?'Follow up '+d.due:'',d.note?.slice(0,180)].filter(Boolean).join(' · '):'';
  const history=old?.history||[];
  const row:Row={id:op.id,rev:op.rev+1,data:d,at:Date.now(),history:summary&&history[0]!==summary?[summary,...history].slice(0,20):history};
  const next=[row,...rows.filter(r=>r!==old)],cipher=seal(next,key);
  if(cipher.length>8000000)return json({error:'Record storage limit reached.'},409);
  const cas="if (redis.call('GET',KEYS[1]) or '')~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]) return 1";
  if(await workspaceRedis(['EVAL',cas,1,key,raw||'',cipher])!==1)return json({error:'Another edit arrived. Retry to reconcile.'},409);
  return json({rows:next});
 }catch(e){return fail(e)}
}
export const GET=handle,POST=handle;
