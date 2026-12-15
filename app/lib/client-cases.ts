import {taxTypes,taxFiles,taxStages,type TaxDraft} from './tax-preparation';
import type {OfficeItem} from './office-schedule';

export const caseTypes=['I-360 · SIJ','I-360 · VAWA spouse','I-360 · VAWA child','I-360 · VAWA parent','I-485 · Family adjustment','Removal proceedings','Other'] as const;
export const fileKinds=['Record','Court notice','Form draft','Evidence','Review memo','Receipt'] as const;
export const stages=['Intake','Gathering evidence','Practitioner review','Awaiting decision','Closed'] as const;
export const checkResults=['Staff review needed','Human interaction required','Access failed','No information returned','Identity unresolved','Change reported','Compared with notice'] as const;
export type CaseFile={id:string;name:string;kind:typeof fileKinds[number]|typeof taxFiles[number];size:number;type:string;sha256:string;added:string};
export type CaseTask={id:string;title:string;owner:string;day:string;created:string;done?:string};
export type Hearing={id:string;at:string;zone:string;source:string;created:string};
export type ClientCase={
 id:string;leadId:number;contactStamp:string;title:string;type:typeof caseTypes[number]|typeof taxTypes[number];year?:number;draft?:TaxDraft;owner:string;stage:typeof stages[number]|typeof taxStages[number];
 created:string;updated:string;files:CaseFile[];tasks:CaseTask[];hearings:Hearing[];
 checks:{result:typeof checkResults[number];source:string;at:string}[];
 notes:{text:string;at:string}[];
};
export type CaseBook={revision:string;cases:ClientCase[]};
export type CaseAction=
 |{action:'create';title:string;type:string;owner:string;year?:number}
 |{action:'tax';draft:TaxDraft}
 |{action:'stage';stage:string}
 |{action:'file';kind:string;name:string;bytes:string}
 |{action:'task';title:string;day:string;owner:string}
 |{action:'resolve';task:string;done:boolean}
 |{action:'hearing';at:string;zone:string;source:string}
 |{action:'check';result:string;source:string}
 |{action:'note';text:string};
export const fileLimit=2*1024*1024;
export function casesFor(book:CaseBook,lead:{id:number;importedAt?:string}){
 return book.cases.filter(m=>m.leadId===lead.id&&m.contactStamp===(lead.importedAt||''));
}
export function hearingLabel(h:Hearing,language='en'){
 return new Date(h.at).toLocaleString(language,{timeZone:h.zone,month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
}
export type CaseEntry=OfficeItem & {caseId:string;caseLabel:string};
export function caseCalendar(cases:ClientCase[]):CaseEntry[]{
 return cases.flatMap(m=>{
  const base={caseId:m.id,leadId:m.leadId,kind:'appointment' as const,status:'open' as const,amount:0,reminderAt:'',reminderState:'off' as const,staffReminderMinutes:-1};
  const tasks=m.tasks.filter(t=>!t.done&&t.day).map(t=>({...base,id:'case-task:'+t.id,title:t.title,caseLabel:m.title+' · Internal task',allDayDate:t.day,dueAt:t.day+'T12:00:00',createdAt:t.created}));
  const hearings=m.hearings.map(h=>({...base,id:'case-hearing:'+h.id,title:'Hearing · Review required',caseLabel:m.title+' · '+hearingLabel(h),dueAt:h.at,createdAt:h.created}));
  return [...tasks,...hearings];
 });
}
