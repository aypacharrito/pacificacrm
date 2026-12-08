import {mergeCallDetection} from "./call-detection";
import {mergeAiCallResult} from "./voice-call-results";
import type {CallLog} from "../components/CallLogReport";

const recordingFields=["recordingSid","recordingUrl","recordingStatus","recordingDeletedAt","transcript","aiSummary"] as const;

/** Polling unchanged recordings must not mark the workspace dirty. */
export function mergeRecordingUpdates(local:CallLog[],remote:CallLog[]){
  const byId=new Map(remote.map(log=>[log.id,log]));
  const byCallSid=new Map(remote.filter(log=>log.callSid).map(log=>[log.callSid!,log]));
  const matched=new Set<string>();
  const merged=local.map(log=>{
    const update=byId.get(log.id)||(log.callSid?byCallSid.get(log.callSid):undefined);
    if(!update)return log;
    matched.add(update.id);
    const changes:Partial<CallLog>={};
    for(const field of recordingFields){
      if(field==='aiSummary'&&update.aiRunId)continue;
      const value=update[field];
      if(value&&value!==log[field])changes[field]=value;
    }
    const detected=mergeAiCallResult(mergeCallDetection(log,update),update);
    if(update.recordingDeletedAt&&log.recordingUrl){const {recordingUrl:_url,...rest}={...detected,...changes};void _url;return rest as CallLog}
    return Object.keys(changes).length?{...detected,...changes}:detected;
  });
  const added=remote.filter(log=>!matched.has(log.id)&&Boolean(log.recordingSid||log.detectionUpdatedAt||log.aiResultAt));
  if(!added.length&&merged.every((log,index)=>log===local[index]))return local;
  return [...added,...merged].slice(0,500);
}
