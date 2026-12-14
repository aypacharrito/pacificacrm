import React,{createContext,useContext} from 'react';

/**
 * Calling from the Pacifica phone app through the business line is not built on
 * Telnyx yet, so the dialer hands calls to this phone's own dialer. Texts still
 * go out from the business number. Calls from Pacifica on a computer are unchanged.
 */
type NativeVoice={status:'off'|'starting'|'ready'|'error';notice:string;available:boolean;busy:boolean;enable:()=>Promise<void>;disable:()=>Promise<void>;call:(number:string)=>Promise<void>};
const unavailable=async()=>{throw Error('Business-line calling from the phone app is coming soon. Call from Pacifica on your computer.')};
const value:NativeVoice={status:'off',notice:'Business-line calls from this phone are coming soon.',available:false,busy:false,enable:unavailable,disable:async()=>{},call:unavailable};
const Context=createContext<NativeVoice>(value);
export const useNativeVoice=()=>useContext(Context);

export function NativeVoiceProvider({children}:{children:React.ReactNode}){
 return <Context.Provider value={value}>{children}</Context.Provider>;
}
