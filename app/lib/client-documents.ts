export type ClientDocument={id:string;name:string;type:'application/pdf';size:number;createdAt:string;source:'doxa'|'owner';carrier:string;kind:string;url:string};
export function cleanDocumentName(value:string){
 const base=value.replace(/\.pdf$/i,'').normalize('NFKD').replace(/[^\w &.,()-]+/g,' ').replace(/\.{2,}/g,' ').replace(/\s+/g,' ').trim().replace(/^[.\s-]+/,'').slice(0,110)||'Document';
 return base+'.pdf';
}
export function cleanClientDocuments(value:unknown):ClientDocument[]{
 if(!Array.isArray(value))return [];
 return value.filter((item):item is ClientDocument=>Boolean(item&&typeof item==='object'&&typeof item.id==='string'&&/^[a-f0-9]{32}$/.test(item.id)&&typeof item.name==='string'&&typeof item.url==='string'&&item.url===`/api/crm/documents?id=${item.id}`)).slice(-100);
}
export function appendClientDocument(existing:unknown,document:ClientDocument){return [...cleanClientDocuments(existing).filter(item=>item.id!==document.id),document].slice(-100)}
/** Documents are written by the server; a stale browser copy can add but never drop one. */
export function mergeClientDocuments(server:unknown,client:unknown){
 const byId=new Map<string,ClientDocument>();for(const item of [...cleanClientDocuments(client),...cleanClientDocuments(server)])byId.set(item.id,item);
 return Array.from(byId.values()).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).slice(-100);
}
