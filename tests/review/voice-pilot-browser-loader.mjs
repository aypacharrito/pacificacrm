import {registerHooks} from 'node:module';
// The pilot loads the browser phone on demand; tests swap in a fake Telnyx device.
registerHooks({resolve(specifier,context,next){return specifier==='./telnyx-device'&&String(context.parentURL||'').includes('voice-pilot-browser')?{url:'data:text/javascript,export async function createTelnyxDevice(...args) { return new globalThis.voiceBrowser.Device(...args) }',shortCircuit:true}:next(specifier,context)}});
