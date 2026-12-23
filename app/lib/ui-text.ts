"use client";
import {Fragment,createContext,createElement,useContext,type ReactNode} from "react";
import {languageLocale,translate,type Language} from "./languages";

/**
 * What the build step in build/ui-text.mjs calls for every piece of interface text. English returns at once.
 * t("Call {0}",name) is text, t.j is the same with React values, t.d is one of our own words held in a variable,
 * and t.n also recognises notices that were filled in earlier ("Saved 3 contacts").
 */
export interface UiText{(key:string,...values:unknown[]):string;j:(key:string,...values:ReactNode[])=>ReactNode;d:<T>(value:T)=>T;n:<T>(value:T)=>T;/** For dates and numbers on screen; English keeps the device's own. */locale?:string}
const parts=new Map<string,string[]>();
function split(text:string){let found=parts.get(text);if(!found){found=text.split(/\{(\d+)\}/);parts.set(text,found)}return found}
// Matches what a template literal prints, so an unset value reads the same in every language.
function fill(text:string,values:unknown[]){return values.length?split(text).map((part,i)=>i%2?String(values[Number(part)]):part).join(""):text}
function nodes(text:string,values:ReactNode[]){return createElement(Fragment,null,...split(text).map((part,i)=>i%2?values[Number(part)]:part))}

const packs:Partial<Record<Language,Record<string,string>>>={};
type Pattern={match:RegExp;text:string;order:number[]};
const patterns:Partial<Record<Language,Pattern[]>>={};
function patternsFor(language:Language){
  return patterns[language]??=Object.entries(packs[language]??{}).flatMap(([key,text])=>{
    const pieces=split(key);
    // Needs a real phrase around the values, or someone's own words could match.
    if(pieces.length<3||pieces.filter((_,i)=>i%2===0).join("").replace(/[^A-Za-z]/g,"").length<6)return [];
    const order:number[]=[];
    return [{match:new RegExp(`^${pieces.map((part,i)=>i%2?(order.push(Number(part)),"(.*?)"):part.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join("")}$`,"s"),text,order}];
  }).sort((a,b)=>b.match.source.length-a.match.source.length);
}
function make(language:Language):UiText{
  const word=(key:string)=>packs[language]?.[key]??translate(key,language);
  if(language==="en")return Object.assign((key:string,...values:unknown[])=>fill(key,values),{j:(key:string,...values:ReactNode[])=>nodes(key,values),d:<T,>(value:T)=>value,n:<T,>(value:T)=>value});
  const seen=new Map<string,string>();
  const notice=(value:string)=>{
    const known=seen.get(value);if(known!==undefined)return known;
    let result=word(value);
    if(result===value&&value.length<400)for(const pattern of patternsFor(language)){
      const found=pattern.match.exec(value);if(!found)continue;
      const values:string[]=[];pattern.order.forEach((slot,i)=>{values[slot]=word(found[i+1])});
      result=fill(pattern.text,values);break;
    }
    if(seen.size>500)seen.clear();
    seen.set(value,result);return result;
  };
  return Object.assign((key:string,...values:unknown[])=>fill(word(key),values),{
    j:(key:string,...values:ReactNode[])=>nodes(word(key),values),
    d:<T,>(value:T)=>(typeof value==="string"?word(value):value) as T,
    n:<T,>(value:T)=>(typeof value==="string"?notice(value):value) as T,
    locale:languageLocale(language),
  });
}
const made:Partial<Record<Language,UiText>>={};
export const english=make("en");
export function textFor(language:Language){return made[language]??=make(language)}

/** Languages kept in their own file, fetched only when someone chooses them. */
const loaders:Partial<Record<Language,()=>Promise<{default:Record<string,string>}>>>={es:()=>import("./ui-text/es"),zh:()=>import("./ui-text/zh")};
const loading:Partial<Record<Language,Promise<void>>>={};
export function packReady(language:Language){return !loaders[language]||!!packs[language]}
export function loadPack(language:Language){
  return loading[language]??=(async()=>{
    try{packs[language]=(await loaders[language]?.())?.default??{};delete made[language];delete patterns[language]}
    catch{delete loading[language]} // offline: English stays, and the next change of language tries again
  })();
}

let current=english;
export const UiTextContext=createContext<UiText>(english);
export function setSharedText(text:UiText){current=text}
/** For helpers outside a component; they read the language when the component using them renders. */
export const uiText:UiText=Object.assign((key:string,...values:unknown[])=>current(key,...values),{
  j:(key:string,...values:ReactNode[])=>current.j(key,...values),d:<T,>(value:T)=>current.d(value),n:<T,>(value:T)=>current.n(value)});
Object.defineProperty(uiText,"locale",{get:()=>current.locale});
export function useUiText(){return useContext(UiTextContext)}
