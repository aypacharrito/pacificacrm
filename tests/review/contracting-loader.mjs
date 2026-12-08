import {registerHooks} from 'node:module';
const sources={
 'clerk-access':`export async function getPacificaAccess(){return globalThis.contractingAccess}`,
 'platform-feature-store':`export async function getPlatformFeatures(){return {miner:false,industryTools:false,contracting:globalThis.contractingEnabled!==false}}`,
};
registerHooks({resolve(specifier,context,next){const name=specifier.split('/').at(-1)?.replace(/\.ts$/,'');return sources[name]?{url:'data:text/javascript,'+encodeURIComponent(sources[name]),shortCircuit:true}:next(specifier,context)}});
