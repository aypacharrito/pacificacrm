import {registerHooks} from 'node:module';
const sources={
'clerk-access':`export async function getPacificaAccess(){return globalThis.testAccess??{allowed:true,role:'owner',userId:'ws_test',email:'owner@example.com'}} export async function isPacificaPlatformOwnerApi(){return true}`,
'clerk-config':`export function isClerkConfigured(){return true}`,
'workspace-storage':`export function workspaceRedisConfig(){return {url:''}} export async function workspaceRedis(){return null} export async function readStoredWorkspace(){return globalThis.testWorkspace} export async function updateStoredWorkspace(id,update){globalThis.testWorkspace=update(globalThis.testWorkspace);return globalThis.testWorkspace} export async function saveWorkspaceChanges(id,before,after){globalThis.testWorkspace=after;return after}`,
'sms-budget':`export async function reserveSms(){return 'reservation'} export async function settleSms(...args){(globalThis.testSettled??=[]).push(args)}`,
'automated-contact':`export async function assertAutomatedContact(){return {profile:{businessName:'Test Agency'}}}`,
'expo-push':`export async function sendExpoPush(){}`,
};
registerHooks({resolve(specifier,context,next){const name=specifier.split('/').at(-1)?.replace(/\.ts$/,'');if(sources[name])return {url:'data:text/javascript,'+encodeURIComponent(sources[name]),shortCircuit:true};return next(specifier,context)}});
registerHooks({resolve(specifier,context,next){if(specifier==='next/server')return {url:'data:text/javascript,export function after(callback){(globalThis.testAfterResponseJobs??=[]).push(callback)}',shortCircuit:true};return next(specifier,context)}});
