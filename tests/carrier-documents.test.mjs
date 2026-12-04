import test from 'node:test';
import assert from 'node:assert/strict';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {documentRequest,pageFacts,combineFacts,missingFacts,draftStatement,unresolved,renderStatementPdf,matchLead,addsNoFacts,helpfulLinks,carrierFromUrl,documentFileName,wrapText,MISSING} from '../app/lib/carrier-documents.ts';
import portals from '../desktop/carrier-portals.json' with {type:'json'};
import {mergeClientDocuments,cleanDocumentName} from '../app/lib/client-documents.ts';

const PUPPIES='Make a statement for Mercury explaining that the homeowners gave away the additional puppies at a local park because they did not want them euthanized at a shelter. Include my contact information and make it a PDF.';
const profile={agentName:'David Pacheco',businessName:'Pacifica Legal Insurance',businessAddress:'100 Example Ave, Los Angeles, CA 90012',callbackNumber:'(213) 555-0148',replyToEmail:'agent@example.test'};
const mercury={url:'https://agents.mercuryinsurance.com/ho/application/summary',title:'Mercury Agent Portal - Homeowners Application',text:['Application Summary','Named Insured','Charlotte Reyes','Property Address','1420 Ocean View Dr, Long Beach, CA 90802','Application Number: HO-4471209','Account #: 88120455','Line of Business','Homeowners HO-3','Date of Birth','01/02/1980','SSN: 123-45-6789'].join('\n')};
async function pdfText(bytes){const pdf=await getDocument({data:bytes.slice(),useSystemFonts:false,isEvalSupported:false,standardFontDataUrl:new URL('../node_modules/pdfjs-dist/standard_fonts/',import.meta.url).pathname}).promise;let text='';for(let n=1;n<=pdf.numPages;n++){const page=await pdf.getPage(n);text+=(await page.getTextContent()).items.map(item=>item.str).join('\n')+'\n'}return {text,pages:pdf.numPages}}

test('the Mercury puppies request is understood without a model call',()=>{
 const request=documentRequest(PUPPIES);
 assert.equal(request.kind,'underwriting-statement');assert.equal(request.carrierHint,'Mercury Insurance');assert.equal(request.includeContact,true);assert.equal(request.wantsPdf,true);
 assert.equal(request.explanation,'the homeowners gave away the additional puppies at a local park because they did not want them euthanized at a shelter');
 for(const other of ['how do I write a statement for Mercury?','What needs my attention today','Call Charlotte tomorrow','Draft a follow-up text for new leads'])assert.equal(documentRequest(other),null,other);
 const natgen=documentRequest('Write a letter for National General stating that the driver sold the 2014 Civic in March, as a PDF');
 assert.equal(natgen.kind,'letter');assert.equal(natgen.carrierHint,'National General');assert.equal(natgen.explanation,'the driver sold the 2014 Civic in March');assert.equal(natgen.includeContact,false);
 assert.equal(documentRequest('Draft an underwriting statement for First Connect explaining the roof was replaced in 2021').carrierHint,'National General');
});

test('carrier facts come only from recognized labels and sensitive fields are never read',()=>{
 const facts=pageFacts(mercury);
 assert.deepEqual(Object.fromEntries(Object.entries(facts).map(([key,value])=>[key,value.value])),{customerName:'Charlotte Reyes',propertyAddress:'1420 Ocean View Dr, Long Beach, CA 90802',applicationNumber:'HO-4471209',accountNumber:'88120455',policyType:'Homeowners',carrier:'Mercury Insurance'});
 assert.equal(JSON.stringify(facts).includes('123-45-6789'),false);assert.equal(JSON.stringify(facts).includes('1980'),false);
 assert.equal(facts.customerName.source,'carrier-page');
 // Free text is never mined for names, and placeholder values are ignored.
 assert.deepEqual(pageFacts({url:'https://example.test',title:'x',text:'We spoke with Maria Lopez about her home.\nApplication Number\nPending'}),{});
});

test('the same reader works for National General, First Connect and unknown portals',()=>{
 for(const portal of portals)for(const domain of portal.domains)assert.ok(carrierFromUrl('https://agents.'+domain+'/app'),domain);
 assert.equal(carrierFromUrl('https://www.natgenagency.com/Quote/Summary')?.name,'National General');
 assert.equal(carrierFromUrl('https://portal.firstconnectinsurance.com/apps/123')?.name,'National General');
 assert.equal(carrierFromUrl('https://www.mercuryfirst.com/agent')?.name,'Mercury Insurance');
 assert.equal(carrierFromUrl('https://evilmercuryinsurance.com.example.test/'),null);
 const natgen=pageFacts({url:'https://www.natgenagency.com/Quote/Summary',title:'NatGen',text:'',pairs:[{label:'Primary Named Insured:',value:'James  Carter'},{label:'Quote Number',value:'Q 5513-002'},{label:'Policy Number',value:'2001234567'},{label:'Driver License Number',value:'D1234567'}]});
 assert.equal(natgen.customerName.value,'James Carter');assert.equal(natgen.quoteNumber.value,'Q 5513-002');assert.equal(natgen.policyNumber.value,'2001234567');assert.equal(natgen.carrier.value,'National General');assert.equal(JSON.stringify(natgen).includes('D1234567'),false);
 const unknown=combineFacts({pages:[{url:'https://agents.smallmutual.example/app',title:'Portal',text:'Insured: Ana Ruiz'}],request:documentRequest('Make a statement for Acme Mutual explaining that the pool was removed')});
 assert.equal(unknown.carrier.value,'Acme Mutual');assert.equal(unknown.carrier.source,'request');
});

test('missing details become visible placeholders that block the PDF; nothing is invented',()=>{
 const request=documentRequest(PUPPIES);
 const facts=combineFacts({pages:[{url:'https://agents.mercuryinsurance.com/x',title:'Mercury',text:'Named Insured: Charlotte Reyes'}],request});
 assert.deepEqual(missingFacts(facts,request),['applicationNumber','propertyAddress']);
 const doc=draftStatement({request,facts,profile,date:new Date('2026-12-03T12:00:00')});
 assert.deepEqual(unresolved(doc),['Property address','Application number']);
 assert.throws(()=>renderStatementPdf(doc),/Fill in or remove: Property address, Application number/);
 // Removing the rows the owner does not want resolves them; the PDF then renders.
 const trimmed={...doc,references:doc.references.filter(item=>!/\[Missing/.test(item.value))};
 assert.equal(unresolved(trimmed).length,0);assert.ok(renderStatementPdf(trimmed).length>800);
 const blank=draftStatement({request:{...request,explanation:''},facts,profile});assert.ok(unresolved(blank).includes('What happened (your explanation)'));
 assert.equal(draftStatement({request:{...request,includeContact:false},facts,profile}).signer.join('|'),'David Pacheco|Pacifica Legal Insurance');
});

test('the full Mercury statement renders as a real, readable PDF with agency contact information',async()=>{
 const request=documentRequest(PUPPIES);const facts=combineFacts({pages:[mercury],request});
 assert.deepEqual(missingFacts(facts,request),[]);
 const doc=draftStatement({request,facts,profile,date:new Date('2026-12-03T12:00:00')});
 const bytes=renderStatementPdf(doc,{name:profile.businessName});
 assert.equal(new TextDecoder().decode(bytes.slice(0,5)),'%PDF-');
 const {text,pages}=await pdfText(bytes);const flat=text.replace(/\s+/g,' ');
 assert.equal(pages,1);
 for(const expected of ['UNDERWRITING STATEMENT','Mercury Insurance Underwriting Department','Charlotte Reyes','1420 Ocean View Dr, Long Beach, CA 90802','HO-4471209','88120455','gave away the additional puppies at a local park','euthanized at a shelter','David Pacheco','Phone: (213) 555-0148','Email: agent@example.test','December 3, 2026'])assert.ok(flat.includes(expected),expected);
 assert.equal(flat.includes('Missing'),false);
 assert.equal(documentFileName(doc,new Date('2026-12-03T12:00:00Z')),'Underwriting Statement - Charlotte Reyes - Mercury Insurance - 2026-12-03.pdf');
});

test('long statements wrap and paginate, and special characters survive',async()=>{
 const request=documentRequest(PUPPIES);const facts=combineFacts({pages:[mercury],request});
 const doc=draftStatement({request,facts,profile,body:Array.from({length:60},(_,i)=>`Sentence ${i+1} about the dog’s “new home” — José (Peña) \\ ok.`).join(' ')});
 const {text,pages}=await pdfText(renderStatementPdf(doc));assert.ok(pages>=2);assert.match(text,/Page 2 of/);assert.match(text,/José \(Peña\)|José/);
 for(const line of wrapText('x'.repeat(400),11,200))assert.ok(line.length<=60);
});

test('fabrication guard rejects added names, numbers and claims',()=>{
 const note='the homeowners gave away the additional puppies at a local park because they did not want them euthanized at a shelter';
 assert.equal(addsNoFacts(note,'The applicants advised that they gave the additional puppies away at a local park because they did not want them euthanized at a shelter.'),true);
 assert.equal(addsNoFacts(note,'The applicants gave the puppies to Jennifer Smith at a local park.'),false);
 assert.equal(addsNoFacts(note,'The applicants gave away 4 puppies at a local park.'),false);
 assert.equal(addsNoFacts(note,'The applicants gave away the puppies, and every new owner signed a vaccination waiver and liability release with the veterinarian.'),false);
});

test('CRM client match is exact or unambiguous, and carrier links never include actions',()=>{
 const leads=[{id:1,name:'Charlotte Reyes'},{id:2,name:'Emily Pinal'},{id:3,name:'Ana Ruiz'},{id:4,name:'Ana Ruiz',deletedAt:'2026-01-01'}];
 assert.equal(matchLead({customerName:{value:'REYES, CHARLOTTE'}},leads)?.id,1);
 assert.equal(matchLead({customerName:{value:'Ana Ruiz'}},leads)?.id,3);
 assert.equal(matchLead({customerName:{value:'Charlotte M Reyes'}},leads)?.id,1);
 assert.equal(matchLead({customerName:{value:'Ana Ruiz'}},[...leads,{id:5,name:'Ana Ruiz'}]),null);
 const page={url:'https://agents.mercuryinsurance.com/app/1',links:[{text:'Applicant Details',href:'https://agents.mercuryinsurance.com/app/1/applicant'},{text:'Submit application',href:'https://agents.mercuryinsurance.com/app/1/submit'},{text:'Policy Information',href:'https://other.example/policy'},{text:'Sign out',href:'https://agents.mercuryinsurance.com/logout'}]};
 assert.deepEqual(helpfulLinks(page,['propertyAddress']).map(link=>link.text),['Applicant Details']);
 assert.deepEqual(helpfulLinks(page,[]),[]);
 assert.equal(MISSING('Carrier'),'[Missing: Carrier]');
});

test('client documents merge by id so a stale browser copy cannot drop a saved PDF',()=>{
 const a={id:'a'.repeat(32),name:'A.pdf',type:'application/pdf',size:1,createdAt:'2026-12-01',source:'doxa',carrier:'',kind:'',url:`/api/crm/documents?id=${'a'.repeat(32)}`};
 const b={...a,id:'b'.repeat(32),createdAt:'2026-12-02',url:`/api/crm/documents?id=${'b'.repeat(32)}`};
 assert.deepEqual(mergeClientDocuments([a,b],[a]).map(item=>item.id),[a.id,b.id]);
 assert.deepEqual(mergeClientDocuments([a],[{...b,url:'https://evil.example/x'}]).map(item=>item.id),[a.id]);
 assert.equal(cleanDocumentName('../../etc/passwd'),'etc passwd.pdf');
});
