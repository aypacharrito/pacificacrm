import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {saveToBedrock,bedrockRoot,createCarrierSession,fileInputs} from '../desktop/carrier-session.mjs';
const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF').toString('base64');

test('Bedrock keeps every version, stays inside its folder and only accepts PDFs',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'bedrock-test-'));
 try{
  const first=saveToBedrock({root,customer:'Charlotte Reyes',name:'Statement.pdf',base64:pdf,meta:{carrier:'Mercury Insurance'}});
  const second=saveToBedrock({root,customer:'Charlotte Reyes',name:'Statement.pdf',base64:pdf});
  assert.equal(path.basename(first.path),'Statement.pdf');assert.equal(path.basename(second.path),'Statement (2).pdf');
  const escaped=saveToBedrock({root,customer:'../../../Windows',name:'..\\..\\evil.pdf',base64:pdf});
  assert.ok(path.resolve(escaped.path).startsWith(path.join(root,'Documents','Pacifica')+path.sep));
  assert.throws(()=>saveToBedrock({root,customer:'A',name:'x.pdf',base64:Buffer.from('MZ').toString('base64')}),/Only a PDF/);
  assert.equal(fs.readFileSync(path.join(root,'Documents','Pacifica','index.jsonl'),'utf8').trim().split('\n').length,3);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});

test('Bedrock root prefers an existing Bedrock install',()=>{
 assert.equal(bedrockRoot({env:{LOCALAPPDATA:'C:/Users/d/AppData/Local'},home:'/h',exists:item=>item.endsWith(path.join('Local','Bedrock'))}),path.join('C:/Users/d/AppData/Local','Bedrock'));
 assert.equal(bedrockRoot({env:{BEDROCK_HOME:'/data/bedrock'},home:'/h',exists:item=>item==='/data/bedrock'}),'/data/bedrock');
});

test('carrier visits stay on the same site and never open action pages',async()=>{
 const contents={isDestroyed:()=>false,isLoading:()=>false,getURL:()=>'https://agents.mercuryinsurance.com/app/1',loadURL:async()=>{throw Error('should not load')},on(){},removeListener(){}};
 const session=createCarrierSession({getContents:()=>contents,tempRoot:os.tmpdir()});
 await assert.rejects(session.visit('https://evil.example/app'),/same carrier site/);
 await assert.rejects(session.visit('http://agents.mercuryinsurance.com/app/2'),/same carrier site/);
 await assert.rejects(session.visit('https://agents.mercuryinsurance.com/app/1/submit'),/does not open pages that change/);
 await assert.rejects(createCarrierSession({getContents:()=>null}).read(),/Open the carrier in a carrier tab/);
 await assert.rejects(session.attach({name:'x.pdf',base64:Buffer.from('nope').toString('base64')},0),/Only a PDF/);
});

test('upload fields are numbered main page first, then frames, like the page script',()=>{
 const input=id=>({nodeName:'INPUT',attributes:['type','file','id',id]});
 const root={nodeName:'#document',children:[{nodeName:'IFRAME',contentDocument:{nodeName:'#document',children:[input('frame')]}},input('main-1'),{nodeName:'DIV',children:[input('main-2'),{nodeName:'INPUT',attributes:['type','text']}]}]};
 assert.deepEqual(fileInputs(root).map(node=>node.attributes[3]),['main-1','main-2','frame']);
});

test('Doxa reads only the active carrier tab, and only while it is on that carrier’s site',async()=>{
 const {EventEmitter}=await import('node:events');const {createCarrierTabs}=await import('../desktop/carrier-tabs.mjs');
 const views=[];
 class View{constructor(){views.push(this);const wc=new EventEmitter();wc.navigationHistory={canGoBack:()=>false};Object.assign(wc,{getURL:()=>this.url,isLoading:()=>false,isDestroyed:()=>false,close(){},setWindowOpenHandler(){},loadURL:async url=>{this.url=url}});this.webContents=wc}setVisible(){}setBounds(){}}
 const win={isDestroyed:()=>false,getContentSize:()=>[800,600],contentView:{addChildView(){},removeChildView(){}}};
 const tabs=createCarrierTabs({getWindow:()=>win,WebContentsView:View,onState(){},session:{fromPartition:()=>({setPermissionRequestHandler(){},setPermissionCheckHandler(){}})}});
 assert.equal(tabs.contents(),null);
 tabs.select('mercury','agency/member');await Promise.resolve();
 assert.equal(tabs.contents(),views[0].webContents);
 views[0].url='https://login.example-idp.test/authorize';assert.equal(tabs.contents(),null,'not while on another website');
 tabs.select('farmers','agency/member');await Promise.resolve();assert.equal(tabs.contents(),views[1].webContents);
});
