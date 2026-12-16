import {test} from 'node:test';
import assert from 'node:assert/strict';
import {externalMember, pluginBridge, pluginConfig} from '../app/lib/connected/plugin-bridge.ts';
import {catalog, entryStatus, isReady, pluginUrl, searchPlugins} from '../app/components/connected/plugin-catalog.ts';

const config = {environment:'development', project:'proj_fixture', client:'test', secret:'fixture', origin:'https://crm.test'};
const owner = {workspace:'workspace-fixture', member:'member-fixture'};
const overview = {providers:{storage:true, google:true, microsoft:false, icloud:{mail:true, calendar:false}},
  accounts:[{provider:'google', enabled:{mail:true, calendar:false}, state:'connected'}]};

test('catalog links are unique, searchable and independent from CRM account status', () => {
  assert.equal(new Set(catalog.map(row => row.id)).size, catalog.length);
  assert.ok(catalog.length >= 400);
  for (const row of catalog) {
    assert.match(pluginUrl(row), /^https:\/\/chatgpt\.com\/plugins\/[Pp]lugin_\w+$/);
    if (row.slug) assert.match(row.slug, /^[\w-]+$/);
  }
  const byName = name => catalog.find(row => row.name === name);
  assert.equal(entryStatus(byName('Gmail'), overview, null), 'Connected');
  assert.equal(entryStatus(byName('Google Calendar'), overview, null), 'Connect');
  assert.equal(entryStatus(byName('Outlook Email'), overview, null), 'Setup required');
  assert.equal(isReady(byName('iCloud Mail').selection, overview), true);
  assert.equal(isReady(byName('iCloud Calendar').selection, overview), false);
  assert.equal(entryStatus(byName('Dropbox'), overview, null), 'ChatGPT');
  assert.equal(entryStatus(byName('Dropbox'), overview, {configured:true,accounts:[]}), 'Connect');
  assert.equal(searchPlugins('apple', '', true, false).length, 2);
  assert.equal(searchPlugins('office 365', '', true, false).length, 2);
  assert.equal(searchPlugins('', '', true, false).length, 6);
  assert.equal(searchPlugins('Hubspot', 'Productivity', false, true).length, 0);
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
  const app={name:'Dropbox',name_slug:'dropbox',categories:['Files'], custom_fields_json:'private'};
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
      return Response.json({data:[app],page_info:{total_count:70}});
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
  assert.deepEqual(results.apps,[{name:'Dropbox',slug:'dropbox',category:'Files'}]);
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
