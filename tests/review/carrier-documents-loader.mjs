import './crm-loader.mjs';
import {registerHooks} from 'node:module';
// Route dependencies are replaced only for modules under app/api, so the real UI and libraries run unchanged.
const sources={
 'clerk-access':`export async function getPacificaAccess(){return globalThis.docAccess||{allowed:true,userId:'owner-1',role:'owner'}}`,
 'workspace-storage':`const kv=globalThis.docKv||(globalThis.docKv=new Map());
  export function workspaceRedisConfig(){return {url:'memory'}}
  export async function workspaceRedis(command){const [name,key,value]=command;if(name==='GET')return kv.has(key)?kv.get(key):null;if(name==='SET'){kv.set(key,value);return 'OK'}if(name==='DEL'){kv.delete(key);return 1}throw Error('unsupported '+name)}
  export async function updateStoredWorkspace(id,update){if(id!==globalThis.docWorkspaceId)throw Error('Workspace not found');globalThis.docWorkspace=update(globalThis.docWorkspace);return globalThis.docWorkspace}
  export async function acquireAutomationLease(){return true}`,
 'ai-provider':`export const aiConfigured=()=>Boolean(globalThis.docAiReply);export const aiModel=()=>'test-model';export const aiReasoning=()=>({});
  export const aiClient=()=>({responses:{create:async args=>{(globalThis.docAiCalls||=[]).push(args);return {status:'completed',output_text:globalThis.docAiReply}}}})`,
};
registerHooks({resolve(specifier,context,next){
 const name=specifier.split('/').at(-1)?.replace(/\.ts$/,'');
 if(sources[name]&&String(context.parentURL||'').includes('/app/api/'))return {url:'data:text/javascript,'+encodeURIComponent(sources[name]),shortCircuit:true};
 return next(specifier,context);
}});
