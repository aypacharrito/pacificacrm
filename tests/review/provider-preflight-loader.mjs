import {registerHooks} from 'node:module';
const sources={
 'phone-assignments':`export async function savePhoneAssignment(a){return a} export async function phoneAssignmentForWorkspace(){return {provider:'telnyx',phoneNumber:'+18185550999',smsStatus:'registered'}} export async function telephonyGet(key){return key==='telnyx:setup'?{messagingProfileId:'mp-test'}:null} export async function telephonySet(){} export async function telephonyLock(){return true} export function teammateId(){return ''} export function lineId(w,m){return m?w+'~'+m:w} export function assignmentLine(a){return a.memberId?a.workspaceId+'~'+a.memberId:a.workspaceId} export async function phoneAssignmentForMember(w){return phoneAssignmentForWorkspace(w)}`,
 'automated-contact':`export async function assertAutomatedContact(){return {profile:{businessName:'Test Agency'}}}`,
 'clerk-access':`export async function getPacificaAccess(){return {allowed:true,userId:'test',email:'test@example.com'}} export async function workspaceBelongsToPlatformOwner(id){return (globalThis.platformOwnerWorkspaces||['test']).includes(id)}`,
 'clerk-config':`export function isClerkConfigured(){return true}`,
 'workspace-storage':`export function workspaceRedisConfig(){return null} export async function workspaceRedis(){return null} export async function readStoredWorkspace(){return globalThis.preflightWorkspace||{leads:[{id:1,phone:'8185550100',smsConsent:true}],profile:{}}} export async function updateStoredWorkspace(){}`
};
registerHooks({resolve(specifier,context,next){const name=specifier.split('/').at(-1)?.replace(/\.ts$/,'');return sources[name]?{url:'data:text/javascript,'+encodeURIComponent(sources[name]),shortCircuit:true}:next(specifier,context)}});
