'use client';
import {useDeveloperTools} from './DeveloperTools';
import {useEffect,useState} from 'react';
type State={dailySummary?:{submitted:number;review:number};attention?:Array<{leadId:number;name:string;channel:string;error:string}>;healthy:boolean;serverSchedule:string;cloudLastStartedAt:string|null;lastRun?:{daily?:{sent:number;failed:number;unavailable:number}}};
export default function CloudAutomationStatus(){
  const developerTools = useDeveloperTools();
 const [state,setState]=useState<State|null>(null),[error,setError]=useState('');
 async function refresh(){try{const response=await fetch('/api/automation/run',{cache:'no-store'});if(!response.ok)throw Error();setState(await response.json());setError('')}catch{setError('Couldn’t check follow-ups. Try again.')}}
 useEffect(()=>{const timer=setTimeout(()=>void refresh(),0);return()=>clearTimeout(timer)},[]);
 return <div className="cloud-automation-status"><b role="status">{error||(!state?'Checking follow-ups…':state.healthy?'Follow-ups active':'Follow-ups need attention')}</b>{developerTools&&state?.serverSchedule&&<p>{state.serverSchedule}</p>}{developerTools&&state?.cloudLastStartedAt&&<small>Last cloud check: {new Date(state.cloudLastStartedAt).toLocaleString()}</small>}{Boolean(state?.dailySummary?.submitted||state?.dailySummary?.review)&&<small>Recent daily outreach: {state!.dailySummary!.submitted} submitted · {state!.dailySummary!.review} need review</small>}{Boolean(state?.attention?.length)&&<details><summary>{state!.attention!.length} deliveries need review</summary>{state!.attention!.map(item=><p key={`${item.leadId}:${item.channel}`}>{item.name} · {item.channel}{developerTools&&item.error?' · '+item.error:''}</p>)}</details>}<button type="button" onClick={()=>void refresh()}>Check status</button></div>;
}
