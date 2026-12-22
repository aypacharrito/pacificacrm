import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {setTimeout as delay} from 'node:timers/promises';

// Use the actual worksheet in a private, offline page. The focused control lives outside the form.
test('an exact vehicle command updates only the draft and leaves keyboard focus alone',async()=>{
  const {outputFiles}=await build({
    stdin:{contents:`
      import {createRoot} from 'react-dom/client';
      import Worksheet from './app/components/AutoQuoteWorksheet';
      import {requestedVehicle,vehicleSourceRequest} from './app/lib/client-navigation';
      const root=createRoot(document.getElementById('fixture'));
      const source={id:19,name:'Fictional Household',clientStatus:'active',licenseNumber:'EXAMPLE',
        importedFields:{'Vehicle 1':'2021 BMW 330i','Vehicle 1 VIN':'B'.repeat(17),'Vehicle 2':'2018 BMW X5','Vehicle 2 VIN':'C'.repeat(17)}};
      const contacts=[source];
      const capture=fields=>window.latest=fields;
      window.renderRequest=(text,serial)=>{
        const match=text?vehicleSourceRequest(text,contacts):null;
        const request=match?.kind==='open'?{id:match.id,serial,vehicle:requestedVehicle(text)}:undefined;
        root.render(<Worksheet line="home-auto" contacts={contacts} requestedSource={request}
          carriers={[]} onDraft={capture} onCarrier={()=>window.launched=true}/>);
      };
      window.renderRequest('',0);`,resolveDir:process.cwd(),loader:'tsx'},
    outfile:'fixture.js',platform:'browser',jsx:'automatic',bundle:true,write:false,
    define:{'process.env.NODE_ENV':'"production"'}
  });
  const {window}=new JSDOM('<!doctype html><textarea id="elsewhere"></textarea><div id="fixture"></div>',
    {url:'https://fixture.invalid',runScripts:'outside-only',pretendToBeVisual:true});
  const calls=[];
  window.fetch=async (url,init)=>{
    calls.push([url,init?.method??'GET']);
    return {ok:true,json:async()=>({rows:[]})};
  };
  const wait=async condition=>{
    for(let i=0;i<150;i++){if(condition())return;await delay(20);}
    assert.fail('The worksheet failed to publish the expected draft');
  };
  try{
    const free=window.document.querySelector('#elsewhere');
    free.focus();
    window.eval(outputFiles.find(f=>f.path.endsWith('.js')).text);
    await wait(()=>window.latest);
    const name=window.document.querySelector('input[placeholder="Customer name"]');
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(name,'Sample Applicant');
    name.dispatchEvent(new window.Event('input',{bubbles:true}));
    await wait(()=>window.latest.name==='Sample Applicant');
    window.renderRequest('Use my 2021 BMW 330i from Clients / Fictional Household',1);
    await wait(()=>window.latest.vehicle==='2021 BMW 330i');
    assert.equal(window.latest.vin,'B'.repeat(17));
    window.renderRequest('Use the 2018 BMW X5 under Fictional Household',2);
    await wait(()=>window.document.body.textContent.includes('No vehicle copied'));
    assert.equal(window.latest.vin,'B'.repeat(17));
    assert.equal(window.latest.name,'Sample Applicant');
    for(const key of ['licenseNumber','dateOfBirth','yearsLicensed','points']){
      assert.equal(window.latest[key],'');
    }
    // The office's starting values stay marked until someone confirms them.
    assert.deepEqual([window.latest.maritalStatus,window.latest.commuteMiles,window.latest.annualMiles,window.latest.assumed],
      ['Single','3','9001','maritalStatus,commuteMiles,annualMiles']);
    [...window.document.querySelectorAll('button')].find(b=>b.textContent==='Confirmed with client').click();
    await wait(()=>window.latest.assumed==='');
    assert.equal(window.latest.annualMiles,'9001');
    free.focus();
    assert.equal(window.latest.contactId,null);
    assert.equal(window.launched,undefined);
    assert.equal(window.document.activeElement,free);
    assert.deepEqual(calls,[['/api/crm/quote-worksheet?line=home-auto','GET']]);
  }finally{window.close();}
});
