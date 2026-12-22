import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {carrierPortals,carriersForLine,quoterIntent,workspaceCarriers} from '../app/lib/carrier-portals.ts';
import {calculateSyntheticTowing} from '../app/lib/integon-value-diagnostic.ts';
import {replayIntegonSample} from '../app/lib/integon-filed-sample.ts';
import {carrierDestination,createCarrierTabs} from '../desktop/carrier-tabs.mjs';

test('reproduces every printed coverage and the historical total from Integon page 288',()=>{
  const sample=replayIntegonSample();
  assert.deepEqual(sample.rows.map(row=>row.calculated),[573,466,168,112,164,1102]);
  assert.deepEqual([sample.premium,sample.fee,sample.total,sample.matches],[2585,50,2635,true]);
  assert.deepEqual([25,35,50].map(limit=>calculateSyntheticTowing({scenario:'synthetic-only',limit}).partialProduct),['9.04400','10.64000','14.36400']);
});
test('ordinary navigation commands select known portals without consuming a quote drafting prompt',()=>{
  assert.equal(quoterIntent('Please open Mercury in a tab.'),'mercury');
  assert.equal(quoterIntent('Open National General portal'),'national-general');
  assert.equal(quoterIntent('Abre el cotizador'),'quoter');
  assert.equal(quoterIntent('Draft an email to Mercury asking for a quote'),null);
  assert.equal(quoterIntent('Open https://example.test'),null);
  for(const portal of carrierPortals)assert.ok(carrierDestination(portal,portal.url));
  const mercury=carrierPortals[0];
  assert.ok(carrierDestination(mercury,'https://auth.mercuryinsurance.com/realm'));
  for(const url of ['http://www.mercuryfirst.com/','https://mercuryfirst.com.example.test','https://user@mercuryfirst.com/','https://mercuryfirst.com:8443/'])assert.equal(carrierDestination(mercury,url),false);
});
test('native tabs reuse only the same member session, isolate carrier pages, and forget a single carrier',async()=>{
  const views=[], sessions=new Map();
  class View {
    constructor(options){this.options=options;views.push(this);const wc=new EventEmitter();wc.navigationHistory={canGoBack:()=>false};
      Object.assign(wc,{getURL:()=>this.url,isLoading:()=>false,isDestroyed:()=>false,close:()=>{this.closed=true;},
        setWindowOpenHandler:handler=>{this.popup=handler;},loadURL:async url=>{this.url=url;}});this.webContents=wc;}
    setVisible(visible){this.visible=visible;} setBounds(bounds){this.bounds=bounds;}
  }
  const win={isDestroyed:()=>false,getContentSize:()=>[800,600],contentView:{addChildView(){},removeChildView(){}}};
  const service=createCarrierTabs({getWindow:()=>win,WebContentsView:View,onState(){},session:{fromPartition(key){
    if(!sessions.has(key))sessions.set(key,{setPermissionRequestHandler(){},setPermissionCheckHandler(){},clearStorageData:async function(){this.cleared=true;},clearAuthCache:async function(){this.authCleared=true;}});
    return sessions.get(key);
  }}});
  service.select('mercury','agency/member-a');service.bounds('mercury',{visible:true,bounds:{x:10,y:70,width:300,height:200}});
  const mercury=views[0];assert.equal(mercury.visible,true);assert.equal(mercury.options.webPreferences.sandbox,true);
  service.select('farmers','agency/member-a');assert.equal(mercury.visible,false);
  service.select('mercury','agency/member-a');assert.equal(views.length,2);
  let blocked=false;mercury.webContents.emit('will-redirect',{preventDefault(){blocked=true;}},'https://example.test');
  assert.equal(blocked,true);assert.equal(mercury.popup().action,'deny');assert.ok(service.state().error);
  mercury.url='https://auth.mercuryinsurance.com/login?state=sensitive';assert.equal(JSON.stringify(service.state()).includes('sensitive'),false);
  await service.action('mercury','forget');assert.equal(mercury.options.webPreferences.session.cleared,true);assert.equal(mercury.options.webPreferences.session.authCleared,true);
  assert.equal(views[1].options.webPreferences.session.cleared,undefined);
  service.select('farmers','agency/member-b');assert.equal(views[1].closed,true);
  assert.notEqual(views[1].options.webPreferences.session,views[2].options.webPreferences.session);
  assert.throws(()=>service.select('other','agency/member-b'));service.reset();
});

test('the Quoter shows Life carriers under Life and the rest under Home & Auto; added carriers show on both', () => {
  const list = workspaceCarriers([{id:'custom-acme', name:'Acme', url:'https://agents.acme-insurance.com/', custom:true}]);
  const ids = line => carriersForLine(list, line).map(item => item.id);
  assert.deepEqual(ids('life'), ['ethos', 'custom-acme']);
  assert.ok(!ids('home-auto').includes('ethos'));
  for (const id of ['mercury', 'national-general', 'farmers', 'custom-acme']) assert.ok(ids('home-auto').includes(id), id);
  assert.equal(carriersForLine(list).length, list.length, 'no line: every carrier');
  assert.equal(carriersForLine(carrierPortals, 'life').length + carriersForLine(carrierPortals, 'home-auto').length, carrierPortals.length);
});

test('three default auto portals, with one Alta tab for either company and no duplicate agent routes',()=>{
  assert.deepEqual(carriersForLine(workspaceCarriers(),'home-auto').map(c=>c.name),['Mercury','National General','Alta']);
  for(const name of ['Alta','Farmers','Bristol West','BristolWest','Farmers and Bristol West'])assert.equal(quoterIntent('open '+name),'farmers');
  for(const name of ['Hagerty','First Connect'])assert.equal(quoterIntent('open '+name),null);
  assert.equal(quoterIntent('open National General'),'national-general');
  assert.equal(carrierDestination(carrierPortals.find(c=>c.id==='national-general'),'https://portal.firstconnectinsurance.com/signin'),false);
});
