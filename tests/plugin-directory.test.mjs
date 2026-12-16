import {test} from 'node:test';
import assert from 'node:assert/strict';
import {externalMember, pluginBridge, pluginConfig} from '../app/lib/connected/plugin-bridge.ts';
import {availablePlugins, entryStatus, searchPlugins} from '../app/components/connected/plugin-catalog.ts';

const config = {environment:'development', project:'proj_fixture', client:'test', secret:'fixture', origin:'https://crm.test'};
const owner = {workspace:'workspace-fixture', member:'member-fixture'};
const overview = {providers:{storage:true, google:true, microsoft:false, icloud:{mail:true, calendar:false}},
  accounts:[{provider:'google', enabled:{mail:true, calendar:false}, state:'connected'}]};

test('discovery and search offer only ready services and verified app accounts', () => {
  assert.deepEqual(availablePlugins(null,null),[]);
  const entries=availablePlugins(overview,null);
  assert.deepEqual(entries.map(e=>e.name),['Gmail','iCloud Mail','Google Calendar']);
  assert.equal(entryStatus(entries[0],overview,null),'Connected');
  assert.equal(entryStatus(entries[2],overview,null),'Connect');
  assert.deepEqual(searchPlugins(entries,'apple').map(e=>e.name),['iCloud Mail']);
  assert.deepEqual(searchPlugins(entries,'office 365'),[]);
  assert.deepEqual(searchPlugins(entries,'Dropbox'),[]);
  assert.deepEqual(searchPlugins(entries,'calendar').map(e=>e.name),['Google Calendar']);
  assert.deepEqual(searchPlugins(entries,'gmail').map(e=>e.name),['Gmail']);
  assert.deepEqual(availablePlugins({...overview,providers:{...overview.providers,storage:false}},null),[]);
  const account={name:'Dropbox',slug:'dropbox',category:'Files',state:'connected'};
  const bridge={configured:true,accounts:[account,{...account,id:'duplicate'}]};
  assert.deepEqual(availablePlugins(null,bridge).map(e=>e.name),['Dropbox']);
  assert.deepEqual(availablePlugins(null,{...bridge,configured:false}),[]);
  assert.deepEqual(availablePlugins(null,{configured:true,accounts:[]}),[]);
});

test('optional service requires a configured HTTPS origin and explicit environment', t => {
  for (const [key, value] of Object.entries({
    PACIFICA_CONNECTED_ORIGIN:config.origin, PACIFICA_PIPEDREAM_PROJECT_ID:config.project,
    PACIFICA_PIPEDREAM_CLIENT_ID:config.client, PACIFICA_PIPEDREAM_CLIENT_SECRET:config.secret,
    PACIFICA_PIPEDREAM_ENVIRONMENT:config.environment,
  })) {
    const original=process.env[key];
    t.after(()=>{if(original===undefined)delete process.env[key];else process.env[key]=original;});
    process.env[key]=value;
  }
  assert.deepEqual(pluginConfig(config.origin), config);
  assert.equal(pluginConfig('https://elsewhere.test'), null);
  delete process.env.PACIFICA_PIPEDREAM_ENVIRONMENT;
  assert.equal(pluginConfig(config.origin), null);
});

test('member-bound Pipedream listing, scoped sign-in, pagination and disconnect', async t => {
  const seen = [], member = externalMember(owner);
  assert.notEqual(member, externalMember({...owner,workspace:'second'}));
  assert.notEqual(member, externalMember({...owner,member:'second'}));
  const bridge = pluginBridge(config,owner);
  const app={name:'Dropbox',name_slug:'dropbox',categories:['Files'],auth_type:'oauth',oauth_app_id:'oa_test',custom_fields_json:'private'};
  let remoteMember=member, target='https://pipedream.com/_static/connect.html?token=temporary';
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = new URL(url).pathname;
    assert.equal(new URL(url).origin,'https://api.pipedream.com');
    assert.equal(init.redirect,'error');
    if(path==='/v1/oauth/token') return Response.json({access_token:'fixture-token',expires_in:3600});
    assert.equal(init.headers.Authorization,'Bearer fixture-token');
    assert.equal(init.headers['x-pd-environment'],'development');
    assert.ok(!JSON.stringify([url,init]).includes(owner.member));
    seen.push([path,init.method]);
    if(path.endsWith('/apps')) {
      assert.equal(new URL(url).searchParams.get('q'),'files & docs');
      assert.equal(new URL(url).searchParams.get('page'),'2');
      return Response.json({data:[app,{...app,name:'Unconfigured',oauth_app_id:null},
        {...app,name:'No account',auth_type:'none'},{...app,name:'Unknown',auth_type:null},
        {...app,name:'API key app',name_slug:'keys',auth_type:'keys'}],page_info:{total_count:70}});
    }
    if(path.endsWith('/tokens')) {
      const body=JSON.parse(init.body);
      assert.equal(body.external_user_id,member);
      assert.equal(body.app_id,'dropbox');
      assert.equal(body.scope,'connect:accounts:write');
      assert.equal(body.success_redirect_uri,config.origin+'/dashboard?plugins=return');
      return Response.json({connect_link_url:target});
    }
    if(init.method==='DELETE')return new Response(null,{status:204});
    assert.equal(path,'/v1/connect/proj_fixture/users/'+member+'/accounts');
    return Response.json([{id:'apn_mine',app,external_id:remoteMember,healthy:true,credentials:'private'}]);
  });
  const results=await bridge.browse('files & docs',2);
  assert.equal(results.more,true);
  assert.deepEqual(results.apps,[{name:'Dropbox',slug:'dropbox',category:'Files'},{name:'API key app',slug:'keys',category:'Files'}]);
  assert.equal(new URL((await bridge.connect('dropbox')).url).searchParams.get('app'),'dropbox');
  target='https://pipedream.com.example.org/unauthorized';
  await assert.rejects(bridge.connect('dropbox'));
  await assert.rejects(bridge.connect('../other'));
  const accounts=await bridge.accounts();
  assert.equal(accounts[0].state,'connected');
  assert.ok(!JSON.stringify(accounts).includes('private'));
  await assert.rejects(bridge.disconnect('apn_other'),{status:404});
  remoteMember=externalMember({...owner,workspace:'second'});
  await assert.rejects(bridge.disconnect('apn_mine'));
  assert.equal(seen.some(([,method])=>method==='DELETE'),false);
  remoteMember=member;
  await bridge.disconnect('apn_mine');
  assert.deepEqual(seen.at(-1),['/v1/connect/proj_fixture/accounts/apn_mine','DELETE']);
});
