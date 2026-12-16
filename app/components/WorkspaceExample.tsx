'use client';

import {useMemo, useState} from 'react';
import type {PreviewType} from './WorkspaceGallery';
import {ClientCaseRecord, LegalClients, type CaseState} from './ClientCases';
import type {ClientCase, CaseFile} from '../lib/client-cases';
import type {Statement} from '../lib/client-balances';
import {defaultWorkspaceProfile} from '../lib/workspace-profile';
import {emptyBook, transition} from '../lib/finance';
import FinanceDesk from './FinanceDesk';
import Icon from './Icon';
import styles from './WorkspaceGallery.module.css';

// These examples have no workspace ID, user data, provider callbacks or transport.
const clients = ['Sofia Rivera','Jordan Ellis','Avery Chen','Daniel Garcia'].map((name,i)=>({
  id:i+1, name, importedAt:'sample', clientStatus:'active' as const,
  phone:'(202) 555-010'+i, email:'client'+i+'@example.invalid',
}));

function makeSamples(tax:boolean){
  const now=Date.now();
  const at=(days:number)=>new Date(now+days*86400000).toISOString();
  const day=(days:number)=>at(days).slice(0,10);
  const file=(name:string,kind:CaseFile['kind'],days:number):CaseFile=>({
    id:kind,name,kind,type:'application/pdf',size:182300+days*3500,added:at(days),sha256:'',
  });
  const entries=clients.map((c,i):ClientCase=>{
    const documents=tax?[file('Wage statement.pdf','W-2',-4),file('Intake organizer.pdf','Organizer',-5)]:
      [file('Hearing notice.pdf','Court notice',-3),file('Supporting records.pdf','Evidence',-5)];
    const titles=tax?['Review wage statements','Collect second W-2','Confirm mailing address','Review draft with client']:
      ['Prepare for hearing','Review family records','Request missing documents','Review petition'];
    const type:ClientCase['type']=tax?'Form 1040':i===0?'Removal proceedings':i===1?'I-485 · Family adjustment':i===2?'Other':'I-360 · SIJ';
    return {
      id:'example-'+i,leadId:c.id,contactStamp:c.importedAt,created:at(-6),updated:at(-1),
      title:tax?'2025 · Form 1040':['Immigration court','Family adjustment','Intake consultation','Juvenile petition'][i],
      owner:i%2?'Taylor Brooks':'Morgan Lee',type,year:tax?2025:undefined,
      stage:tax?(i===0?'Preparer review':i===2?'Intake':'Preparing'):(i===0?'Practitioner review':i===2?'Intake':'Gathering evidence'),
      files:i===2?[]:documents,
      tasks:[{id:'task'+i,title:titles[i],day:day(i+2),owner:i%2?'Taylor Brooks':'Morgan Lee',created:at(-1)}],
      hearings:!tax&&i===0?[{id:'hearing',at:day(18)+'T17:00:00.000Z',zone:'America/Los_Angeles',source:'Court notice',created:at(-2)}]:[],
      notes:[{text:tax?'Intake completed. Review outstanding documents.':'Intake completed. Follow-up scheduled.',at:at(-2)}],checks:[],
      draft:tax&&i===0?{filing:'Single',confirmed:true,updated:at(-1),w2:[{source:'W-2',wages:6575000,withheld:630000}]}:undefined,
    };
  });
  const balances=clients.map((_,i):Statement=>({
    revision:'example',branding:{recipient:'',link:'',logo:''},
    ledger:{entries:[
      {id:'paid',kind:'payment',amount:15000,description:'Initial payment',at:at(-3)},
      {id:'fee',kind:'fee',amount:(tax?45000:105000)+10000*i,description:tax?'Return preparation':'Legal services',at:at(-5)},
    ],plan:{first:day(7),monthly:15000,baseline:15000}},
  }));
  return {entries,balances};
}

function ClientExample({tax}:{tax:boolean}){
  const [selected,select]=useState<number|undefined>(clients[0].id);
  const {entries,balances}=useMemo(()=>makeSamples(tax),[tax]);
  const lead=clients.find(c=>c.id===selected);
  const readOnly=async()=>{throw Error('This is a read-only example.')};
  const state:CaseState={
    tax,book:{revision:'example',cases:entries},busy:false,loaded:true,error:'',
    refresh:async()=>select(clients[0].id),save:readOnly,original:readOnly,
  };
  return <div className={styles.example}>
    <div className={styles.directory} data-open={!!lead}>
      <LegalClients state={state} leads={clients} onOpen={select}/>
    </div>
    {lead&&<aside key={lead.id} className={'contact-drawer legal-drawer '+styles.record} aria-label={'Preview for '+lead.name}>
      <header>
        <div className="drawer-person"><i>{lead.name.split(' ').map(p=>p[0]).join('')}</i>
          <span><small>Sample client · Read only</small><h2>{lead.name}</h2><small>{lead.phone}</small></span>
        </div>
        <button type="button" aria-label="Show client list" onClick={()=>select(undefined)}><Icon name="close"/></button>
      </header>
      <ClientCaseRecord state={state} lead={lead} owner="Sample office" profile={defaultWorkspaceProfile} sampleBalance={balances[lead.id-1]} calendar={()=>{}}>
        <div className="case-record"><div className="case-group">
          <b>Contact information</b><p>{lead.phone}</p><p>{lead.email}</p>
        </div></div>
      </ClientCaseRecord>
    </aside>}
  </div>;
}

function DealershipExample(){
  const [book]=useState(()=>[2,1,0].reduce((previous,i)=>transition(previous,{
    action:'new',person:i,co:-1,car:i,scenario:0,
  },Date.now(),String(i+1).padStart(6,'0')),emptyBook()));
  return <div className={styles.dealer}>
    <FinanceDesk workspace="" brand="Sample dealership" entry="inventory" admin={false} previewBook={book}/>
  </div>;
}

export default function WorkspaceExample({type}:{type:PreviewType}){
  return type==='automotive'?<DealershipExample/>:<ClientExample tax={type==='tax'}/>;
}
