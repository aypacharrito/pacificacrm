import test from 'node:test';
import assert from 'node:assert/strict';
import {getPacificaAccess,workspaceAutomationAccess,isPacificaOwnerApi} from '../../app/lib/clerk-access.ts';
import {archonWorkspaceUrl,canOpenArchon} from '../../app/lib/archon-owner.ts';
import ArchonPage from '../../app/dashboard/archon/page.tsx';
import {GET as privateGet, POST as privatePost} from '../../app/api/ai/archon/route.ts';
import {POST as computerPost} from '../../app/api/integrations/archon/route.ts';
import {GET as getPlugins, POST as changePlugins} from '../../app/api/connected/plugins/route.ts';
const owner=metadata=>({id:'owner-id',primaryEmailAddress:{emailAddress:'test@example.com'},emailAddresses:[],privateMetadata:metadata});
test('plugin accounts require full workspace access and same-origin changes even when the bridge is disabled',async t=>{
  const saved=process.env.PACIFICA_PIPEDREAM_CLIENT_ID;
  delete process.env.PACIFICA_PIPEDREAM_CLIENT_ID;
  t.after(()=>{if(saved!==undefined)process.env.PACIFICA_PIPEDREAM_CLIENT_ID=saved;});
  const permissions={pacificaManaged:true,pacificaPermanentAccess:true};
  const origin='https://preview.example.test', url=origin+'/api/connected/plugins';
  const post=source=>new Request(url,{method:'POST',headers:{origin:source},body:'{}'});
  for(const identity of [undefined,owner({...permissions,pacificaAccessScope:'read-only'}),
    owner({...permissions,pacificaAccessScope:'miner-only'}),owner({...permissions,pacificaAccessPaused:true})]){
    globalThis.identity=identity;
    assert.equal((await getPlugins(new Request(url))).status,403);
    assert.equal((await changePlugins(post(origin))).status,403);
  }
  globalThis.identity=owner(permissions);
  const response=await getPlugins(new Request(url));
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),{configured:false,accounts:[]});
  assert.equal((await changePlugins(post('https://other.test'))).status,403);
  assert.equal((await changePlugins(post(origin))).status,503);
});
test('private activity, pairing and benchmark routes enforce the exact owner and origin',async t=>{
  const permissions={pacificaManaged:true,pacificaPermanentAccess:true};
  const old=[process.env.PACIFICA_ARCHON_OWNER_USER_ID,process.env.PACIFICA_ARCHON_WORKSPACE_ID];
  const fields=['PACIFICA_ARCHON_OWNER_USER_ID','PACIFICA_ARCHON_WORKSPACE_ID'];
  t.after(()=>fields.forEach((key,i)=>{if(old[i]===undefined)delete process.env[key];else process.env[key]=old[i];}));
  for(const field of fields) process.env[field]='owner-id';
  const url='https://preview.example.test/api/ai/archon';
  const post=(origin)=>new Request(url,{method:'POST',headers:{origin},body:JSON.stringify({action:'pair'})});
  globalThis.workspaceOwner=owner(permissions);
  for(const identity of [undefined,{...owner(permissions),id:'different-owner'},
    {...owner({pacificaRole:'manager',pacificaWorkspaceId:'owner-id'}),id:'manager'},
    owner({...permissions,pacificaAccessScope:'read-only'}),owner({...permissions,pacificaAccessPaused:true})]){
    globalThis.identity=identity;
    assert.equal((await privateGet(new Request(url+'?run=private'))).status,404);
    assert.equal((await privatePost(post('https://preview.example.test'))).status,404);
  }
  globalThis.identity=owner(permissions);
  const allowed=await privateGet(new Request(url+'?capability=1'));
  assert.deepEqual(await allowed.json(),{privateWorkspace:true});
  assert.equal(allowed.headers.get('cache-control'),'no-store');
  assert.equal((await privatePost(post('https://different.example.test'))).status,403);
  assert.equal((await computerPost(post('https://preview.example.test'))).status,401);
});
test('workspace owners and their team lose API and cron access when trial expires or is locked',async()=>{
 globalThis.paid=false;globalThis.identity=owner({pacificaManaged:true,pacificaTrialEndsAt:'2000-01-01'});globalThis.workspaceOwner=globalThis.identity;
 assert.equal((await getPacificaAccess()).allowed,false);assert.equal(await workspaceAutomationAccess('owner-id'),false);assert.equal(await isPacificaOwnerApi(),false);
 globalThis.identity={...owner({pacificaRole:'agent',pacificaWorkspaceId:'owner-id'}),id:'agent-id'};assert.equal((await getPacificaAccess()).allowed,false);
 globalThis.workspaceOwner=owner({pacificaManaged:true,pacificaTrialEndsAt:'2099-01-01'});assert.equal((await getPacificaAccess()).role,'agent');assert.equal((await getPacificaAccess()).allowed,true);assert.equal(await workspaceAutomationAccess('owner-id'),true);
 globalThis.workspaceOwner.privateMetadata.pacificaAccessPaused=true;assert.equal((await getPacificaAccess()).allowed,false);assert.equal(await workspaceAutomationAccess('owner-id'),false);
 globalThis.paid=true;assert.equal((await getPacificaAccess()).allowed,false);delete globalThis.workspaceOwner.privateMetadata.pacificaAccessPaused;globalThis.workspaceOwner.privateMetadata.pacificaTrialEndsAt='2000-01-01';assert.equal((await getPacificaAccess()).allowed,true);
});
test('permanent grants work for the owner and team; limited scopes also constrain cron',async()=>{
 globalThis.paid=false;globalThis.identity=owner({pacificaManaged:true,pacificaPermanentAccess:true});globalThis.workspaceOwner=globalThis.identity;
 assert.equal((await getPacificaAccess()).allowed,true);assert.equal(await workspaceAutomationAccess('owner-id'),true);
 globalThis.workspaceOwner.privateMetadata.pacificaAccessScope='miner-only';assert.equal(await workspaceAutomationAccess('owner-id'),false);assert.equal(await workspaceAutomationAccess('owner-id','miner'),false);
 globalThis.identity={...owner({pacificaRole:'agent',pacificaWorkspaceId:'owner-id'}),id:'agent-id'};assert.equal((await getPacificaAccess()).allowed,true);
 globalThis.workspaceOwner.privateMetadata.pacificaAccessScope='read-only';assert.equal(await workspaceAutomationAccess('owner-id','miner'),false);
 globalThis.workspaceOwner.privateMetadata.pacificaAccessPaused=true;assert.equal((await getPacificaAccess()).allowed,false);
});
test('only the Pacifica platform owner can run Miner automation',async()=>{
 globalThis.optionalFeatures={miner:true,industryTools:false};
 globalThis.identity={...owner({pacificaManaged:true,pacificaPermanentAccess:true}),primaryEmailAddress:{emailAddress:'pacificalegalinsurance@gmail.com'}};globalThis.workspaceOwner=globalThis.identity;
 assert.equal(await workspaceAutomationAccess('owner-id','miner'),true);
 globalThis.optionalFeatures={miner:false,industryTools:false};assert.equal(await workspaceAutomationAccess('owner-id','miner'),false);assert.equal(await workspaceAutomationAccess('owner-id','crm'),true);
});

test('Archon requires the exact authenticated owner and workspace with full access',async t=>{
  const permitted = {pacificaManaged:true,pacificaPermanentAccess:true};
  const fields = ['PACIFICA_ARCHON_OWNER_USER_ID','PACIFICA_ARCHON_WORKSPACE_ID'];
  const previous = fields.map(key=>process.env[key]);
  t.after(()=>fields.forEach((key,index)=>{
    if(previous[index]===undefined) delete process.env[key];
    else process.env[key]=previous[index];
  }));
  process.env.PACIFICA_ARCHON_OWNER_USER_ID='owner-id';
  process.env.PACIFICA_ARCHON_WORKSPACE_ID='owner-id';
  globalThis.identity=owner(permitted);
  globalThis.workspaceOwner=globalThis.identity;
  assert.equal(canOpenArchon(await getPacificaAccess()),true);

  for(const role of ['agent','manager']) {
    globalThis.identity={...owner({pacificaRole:role,pacificaWorkspaceId:'owner-id'}),id:`${role}-id`};
    assert.equal((await getPacificaAccess()).allowed,true);
    assert.equal(canOpenArchon(await getPacificaAccess()),false);
    await assert.rejects(ArchonPage(),/NOT_FOUND/);
  }
  globalThis.identity={...owner(permitted),id:'other-owner'};
  assert.equal(canOpenArchon(await getPacificaAccess()),false);
  await assert.rejects(ArchonPage(),/NOT_FOUND/);
  globalThis.identity=owner({...permitted,pacificaWorkspaceId:'other-workspace'});
  assert.equal(canOpenArchon(await getPacificaAccess()),false);
  await assert.rejects(ArchonPage(),/NOT_FOUND/);
  globalThis.identity=owner({...permitted,pacificaAccessScope:'read-only'});
  assert.equal(canOpenArchon(await getPacificaAccess()),false);
  globalThis.identity=owner({...permitted,pacificaAccessPaused:true});
  assert.equal(canOpenArchon(await getPacificaAccess()),false);
  globalThis.identity=undefined;
  assert.equal(canOpenArchon(await getPacificaAccess()),false);
  await assert.rejects(ArchonPage(),/\/login/);
  delete process.env.PACIFICA_ARCHON_WORKSPACE_ID;
  globalThis.identity=owner(permitted);
  assert.equal(canOpenArchon(await getPacificaAccess()),false);
});

test('Archon links require HTTPS and discard credential-bearing URLs',t=>{
  const key='PACIFICA_ARCHON_WORKSPACE_URL';
  const previous=process.env[key];
  t.after(()=>{if(previous===undefined)delete process.env[key];else process.env[key]=previous;});
  delete process.env[key];
  assert.equal(archonWorkspaceUrl(),null);
  for(const url of ['http://archon.example.test','https://token@archon.example.test/','https://archon.example.test/?key=test','https://archon.example.test/#key=test']) {
    process.env[key]=url;
    assert.equal(archonWorkspaceUrl(),null);
  }
  process.env[key]='https://archon.example.test/archon/';
  assert.equal(archonWorkspaceUrl()?.pathname,'/archon/');
});
