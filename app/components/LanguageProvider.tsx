"use client";
import {createContext,useContext,useEffect,useMemo,useReducer,useSyncExternalStore,type ReactNode} from "react";
import {cleanLanguage,languageTag,languages,type Language} from "../lib/languages";
import {UiTextContext,loadPack,packReady,setSharedText,textFor} from "../lib/ui-text";
type Preferences={language:Language;writingLanguage:Language};
type LanguageContext=Preferences&{setLanguage:(value:Language)=>void;setWritingLanguage:(value:Language)=>void;t:(text:string)=>string};
const Context=createContext<LanguageContext>({language:"en",writingLanguage:"en",setLanguage:()=>{},setWritingLanguage:()=>{},t:text=>text});
const preferenceKey="pacifica:languages",changeEvent="pacifica:language-change";
let memory="{}";
function snapshot(){try{return localStorage.getItem(preferenceKey)||memory}catch{return memory}}
function subscribe(callback:()=>void){window.addEventListener(changeEvent,callback);window.addEventListener("storage",callback);return()=>{window.removeEventListener(changeEvent,callback);window.removeEventListener("storage",callback)}}
// Start fetching the chosen language with the page, before the first render needs it.
if(typeof window!=="undefined")try{void loadPack(cleanLanguage(JSON.parse(localStorage.getItem(preferenceKey)||"{}").language))}catch{}
export function LanguageProvider({children}:{children:ReactNode}){
 const saved=useSyncExternalStore(subscribe,snapshot,()=>"{}");
 let preferences:Partial<Preferences>={};try{preferences=JSON.parse(saved)||{}}catch{}
 const language=cleanLanguage(preferences.language),writingLanguage=language;
 useEffect(()=>{document.documentElement.lang=languageTag(language)},[language]);
 const [,refresh]=useReducer((count:number)=>count+1,0),ready=packReady(language);
 useEffect(()=>{if(ready)return;let open=true;void loadPack(language).then(()=>{if(open)refresh()});return()=>{open=false}},[language,ready]);
 const ui=textFor(language);setSharedText(ui);
 function save(next:Language,writing:Language){memory=JSON.stringify({language:next,writingLanguage:writing});try{localStorage.setItem(preferenceKey,memory)}catch{}window.dispatchEvent(new window.Event(changeEvent))}
 const value=useMemo(()=>({language,writingLanguage,setLanguage:(value:Language)=>save(value,value),setWritingLanguage:(value:Language)=>save(value,value),t:(text:string)=>ui(text)}),[language,writingLanguage,ui]);
 return <Context.Provider value={value}><UiTextContext.Provider value={ui}>{children}</UiTextContext.Provider></Context.Provider>;
}
export const useLanguage=()=>useContext(Context);
export function LanguageSelect({writing=false,disabled=false}:{writing?:boolean;disabled?:boolean}){const {language,writingLanguage,setLanguage,setWritingLanguage,t}=useLanguage();return <label className="language-select"><span>{t(writing?"Writing language":"Language")}</span><select disabled={disabled} aria-label={t(writing?"Writing language":"Language")} value={writing?writingLanguage:language} onChange={event=>(writing?setWritingLanguage:setLanguage)(cleanLanguage(event.target.value))}>{Object.entries(languages).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}
