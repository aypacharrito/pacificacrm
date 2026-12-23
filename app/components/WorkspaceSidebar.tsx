"use client";

import {useState,useTransition,type CSSProperties,type ReactNode} from "react";
import Image from "next/image";
import {useLanguage} from "./LanguageProvider";
import Icon from "./Icon";
import {openOnPress} from "../lib/open-on-press";
import CoveMark from "./connected/CoveMark";

type Props={
  nav:[string,string,string][]; active:string; count:number; messageUnreadCount:number;
  visibleAssistantName:string; sidebarCollapsed:boolean; toggleSidebar:()=>void;
  openTab:(id:string)=>void; preloadView?:(id:string)=>void; extra?:ReactNode; children:ReactNode;
};

export default function WorkspaceSidebar({nav,active,count,messageUnreadCount,visibleAssistantName,
  sidebarCollapsed,toggleSidebar,openTab,preloadView,extra,children}:Props){
  const {t}=useLanguage();
  // The tab lights up and opens on press, like a Mac sidebar. The highlight lives here and the page is built as a
  // transition, so the light never waits for the page.
  const [opening,startOpening]=useTransition();
  const [target,setTarget]=useState("");
  const shown=opening&&target?target:active;
  const open=(id:string)=>{setTarget(id);startOpening(()=>openTab(id))};
  const press=(id:string)=>openOnPress(()=>open(id));
  const navRow=shown==="cove"?nav.length:nav.findIndex(([id])=>id===shown);
  return <aside className="sidebar">
      <button type="button" className="logo sidebar-logo-toggle" onClick={toggleSidebar} aria-expanded={!sidebarCollapsed} aria-label={sidebarCollapsed?"Expand sidebar":"Collapse sidebar"} title={sidebarCollapsed?"Expand sidebar":"Collapse sidebar"}><span className="brand-mark"><Image src="/pacifica-mark.png" width={32} height={32} alt="" priority/></span><div><b>PACIFICA</b></div></button>
      <nav aria-label={t("Workspace")} data-selection={navRow>=0} style={{"--nav-row":Math.max(0,navRow)} as CSSProperties}>{nav.map(([id,rawLabel,icon])=>{const label=t(rawLabel);return <button key={id} className={shown===id?"active":""} aria-label={id==="messages"&&messageUnreadCount?`${label}, ${messageUnreadCount} unread`:label} title={label} aria-current={shown===id?"page":undefined} onMouseEnter={()=>preloadView?.(id)} onFocus={()=>preloadView?.(id)} {...press(id)}><Icon name={icon}/><span>{label}</span>{id==="leads"&&<em>{count}</em>}{id==="messages"&&messageUnreadCount>0&&<em className="message-unread">{Math.min(99,messageUnreadCount)}</em>}</button>})}
        <button type="button" className={shown==="cove"?"cove-nav-link active":"cove-nav-link"} aria-current={shown==="cove"?"page":undefined} aria-label={`${visibleAssistantName}, full page`} title={visibleAssistantName} onMouseEnter={()=>preloadView?.("ai")} onFocus={()=>preloadView?.("ai")} {...press("cove")}><CoveMark size={20} open={shown==="cove"}/><span>{visibleAssistantName}</span></button>
        {extra}
      </nav>
      {children}
    </aside>;
}
