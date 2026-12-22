'use client';
import {useState} from 'react';
import css from './InstagramWorkspace.module.css';

type Result={data:{id:string,name:string,tasks?:string[],account_status?:number}[],more:boolean};
type Status={ready:boolean,authorized?:boolean,pages?:Result|null,ads?:Result|null,expires?:number};
function Assets({result,pages=false}:{result?:Result|null,pages?:boolean}){
 const title=pages?'Facebook Pages':'Ad accounts';
 return <div><h3>{title}</h3>
  {!result?<p>Meta did not return this list. Check permissions and reconnect.</p>:
   !result.data.length?<p>{pages?'No Pages returned. In Business Suite check the portfolio and your Page access, then reconnect.':'No ad accounts returned. Check your account access in Ads Manager.'}</p>:
    result.data.map(item=><p key={item.id}><strong>{item.name}</strong> · ending {item.id.slice(-4)}<br/>
     {pages?(item.tasks?.includes('ADVERTISE')?'Advertising task listed':'Advertising task unconfirmed'):
      (item.account_status===1?'Active in Meta':'Review status in Ads Manager')}</p>)}
  {result?.more&&<p>Partial list. See all assets in Meta.</p>}
 </div>;
}
export default function FacebookAccess(){
 const [state,set]=useState<Status>(),[busy,working]=useState(false),[note,say]=useState('');
 async function check(clear=false){
  if(busy)return;
  working(true);say('');set(undefined);
  try{
   const r=await fetch('/api/facebook/connect',{method:clear?'POST':'GET',cache:'no-store'});
   if(!r.ok)throw Error(r.status===403?'Sign in with full workspace access.':'Unable to verify Facebook. Try again.');
   if(clear)say('Saved access removed from Vyra. Manage Meta permissions in Facebook.');
   else set(await r.json());
  }catch(e){say(e instanceof Error?e.message:'Check your connection.')}
  finally{working(false)}
 }
 return <details className={css.launch}>
  <summary>Facebook connection</summary>
  <p>Check which Pages and ad accounts Facebook shares with Vyra. This check cannot submit ads, change billing or post.</p>
  <button disabled={busy} onClick={()=>void check()}>{busy?'Checking…':'Check Facebook access'}</button>
  {state?.ready===false&&<p role="status">Pacifica needs Facebook Login for Business configured. You can still open Business Suite and Ads Manager above.</p>}
  {state?.ready&&<>
   <a href="/api/facebook/connect?authorize=1">{state.authorized?'Reconnect Facebook':'Connect Facebook'}</a>
   <p>Save local clips before sign-in. Return here and check access after authorizing.</p>
   {state.authorized&&<>
    <div className={css.fields}><Assets result={state.pages} pages/><Assets result={state.ads}/></div>
    <p>Saved authorization expires {new Date(state.expires!).toLocaleDateString()}. Confirm the Page, billing and campaign eligibility in Ads Manager.</p>
    <button disabled={busy} onClick={()=>{if(window.confirm('Remove Facebook access from this Vyra workspace member?'))void check(true)}}>Disconnect Facebook</button>
   </>}
  </>}
  <p role="status">{note}</p>
 </details>;
}
