"use client";

import type {CSSProperties, ReactNode} from "react";
import Image from "next/image";
import {useLanguage} from "./LanguageProvider";
import Icon from "./Icon";
import CoveMark from "./connected/CoveMark";

type Props={
  nav:[string,string,string][]; active:string; count:number; messageUnreadCount:number;
  visibleAssistantName:string; sidebarCollapsed:boolean; toggleSidebar:()=>void;
  openTab:(id:string)=>void; preloadView?:(id:string)=>void; extra?:ReactNode; children:ReactNode;
};

export default function WorkspaceSidebar({nav,active,count,messageUnreadCount,visibleAssistantName,
  sidebarCollapsed,toggleSidebar,openTab,preloadView,extra,children}:Props){
  const {t}=useLanguage();
  const navRow=active==="cove"?nav.length:nav.findIndex(([id])=>id===active);
  return <aside className="sidebar">
      <button type="button" className="logo sidebar-logo-toggle" onClick={toggleSidebar} aria-expanded={!sidebarCollapsed} aria-label={sidebarCollapsed?"Expand sidebar":"Collapse sidebar"} title={sidebarCollapsed?"Expand sidebar":"Collapse sidebar"}><span className="brand-mark"><Image src="/pacifica-mark.png" width={32} height={32} alt="" priority/></span><div><b>PACIFICA</b></div></button>
      <nav aria-label={t("Workspace")} data-selection={navRow>=0} style={{"--nav-row":Math.max(0,navRow)} as CSSProperties}>{nav.map(([id,rawLabel,icon])=>{const label=t(rawLabel);return <button key={id} className={active===id?"active":""} aria-label={id==="messages"&&messageUnreadCount?`${label}, ${messageUnreadCount} unread`:label} title={label} aria-current={active===id?"page":undefined} onMouseEnter={()=>preloadView?.(id)} onFocus={()=>preloadView?.(id)} onClick={()=>openTab(id)}><Icon name={icon}/><span>{label}</span>{id==="leads"&&<em>{count}</em>}{id==="messages"&&messageUnreadCount>0&&<em className="message-unread">{Math.min(99,messageUnreadCount)}</em>}</button>})}
        <button type="button" className={active==="cove"?"cove-nav-link active":"cove-nav-link"} aria-current={active==="cove"?"page":undefined} aria-label={`${visibleAssistantName}, full page`} title={visibleAssistantName} onMouseEnter={()=>preloadView?.("ai")} onFocus={()=>preloadView?.("ai")} onClick={()=>openTab("cove")}><CoveMark size={20} open={active==="cove"}/><span>{visibleAssistantName}</span></button>
        {extra}
      </nav>
      {children}
    </aside>;
}
