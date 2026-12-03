"use client";

import {useCallback, useEffect, useId, useRef, useState} from "react";
import {ConversationDialog} from "./ConversationOptions";
import DialerBackdrop from "./DialerBackdrop";
import {useLanguage} from "./LanguageProvider";

type Choice = {kind:"plain"} | {kind:"link"; url:string} | {kind:"file"; image:Blob; name:string};
type Props = {
  workspace:string; member:string; appearance:"dark"|"light"; lightUrl:string; darkUrl:string;
  open:boolean; onClose:()=>void;
};
const fileTypes = ["image/jpeg","image/png","image/webp","image/gif","image/avif"];
const maxBytes = 15 * 1024 * 1024;

// Files stay in this browser. A transaction must commit before the preview changes.
async function wallpaperRecord(key:string, change?:{value:Choice|null}):Promise<Choice|null> {
  const db = await new Promise<IDBDatabase>((resolve,reject)=>{
    const request = indexedDB.open("pacifica-personal-wallpapers",1);
    request.onupgradeneeded = ()=>request.result.createObjectStore("dialer");
    request.onsuccess = ()=>resolve(request.result);
    request.onerror = ()=>reject(request.error);
  });
  try {
    return await new Promise<Choice|null>((resolve,reject)=>{
      const transaction = db.transaction("dialer",change ? "readwrite" : "readonly");
      const store = transaction.objectStore("dialer");
      const request = change ? (change.value ? store.put(change.value,key) : store.delete(key)) : store.get(key);
      transaction.oncomplete = ()=>resolve(change ? change.value : request.result ?? null);
      transaction.onabort = transaction.onerror = ()=>reject(transaction.error || Error("Wallpaper storage unavailable"));
    });
  } finally { db.close(); }
}

export default function PersonalDialerWallpaper({workspace,member,appearance,lightUrl,darkUrl,open,onClose}:Props) {
  const {t} = useLanguage();
  const key = JSON.stringify([workspace,member]);
  const [choice,setChoice] = useState<Choice|null>(null);
  const [image,setImage] = useState("");
  const [address,setAddress] = useState("");
  const [notice,setNotice] = useState("");
  const [saving,setSaving] = useState(false);
  const [ready,setReady] = useState(false);
  const isSaving = useRef(false);
  const alive = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const objectUrl = useRef("");
  const urlId = useId();
  const display = useCallback((item:Choice|null)=>{
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = item?.kind === "file" ? URL.createObjectURL(item.image) : "";
    setImage(objectUrl.current);
    setChoice(item);
  },[]);
  useEffect(()=>{
    let active = true;
    alive.current = true;
    wallpaperRecord(key).then(item=>{if(active)display(item)})
      .catch(()=>{if(active)setNotice("Wallpaper storage is unavailable on this device.")})
      .finally(()=>{if(active)setReady(true)});
    return ()=>{
      active=false;
      alive.current=false;
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      objectUrl.current="";
    };
  // The parent keys this component by workspace and member.
  },[key,display]);
  async function save(next:Choice|null) {
    if(isSaving.current || !ready)return;
    isSaving.current=true;setSaving(true);setNotice("");
    try {
      await wallpaperRecord(key,{value:next});
      if(alive.current){display(next);setAddress("");onClose()}
    } catch { if(alive.current)setNotice("Could not save the wallpaper. Check this device's storage and try again."); }
    finally {isSaving.current=false;if(alive.current)setSaving(false)}
  }
  async function chooseFile(file?:File) {
    if(!file)return;
    if(!fileTypes.includes(file.type)||file.size>maxBytes){setNotice("Choose a JPG, PNG, WebP, GIF or AVIF up to 15 MB.");return}
    await save({kind:"file",image:file,name:file.name});
  }
  function chooseLink() {
    try {
      const url = new URL(address.trim());
      if(url.protocol!=="https:" || url.username || url.password)throw Error();
      void save({kind:"link",url:url.href});
    } catch {setNotice("Enter an HTTPS image address.")}
  }
  const override = choice?.kind==="file" ? image : choice?.kind==="link" ? choice.url : "";
  const disabled = saving || !ready;
  return <>
    <DialerBackdrop appearance={appearance} lightUrl={choice ? override : lightUrl} darkUrl={choice ? override : darkUrl}/>
    {open && <ConversationDialog title={t("Dialer wallpaper")} onClose={onClose} actions={dismiss=><div className="conversation-sheet-actions"><button type="button" onClick={dismiss}>{t("Done")}</button></div>}>
      <div className="personal-wallpaper">
        <p>{t("Your wallpaper on this device")}{choice?.kind==="file" && <> · {choice.name}</>}</p>
        <input type="file" ref={fileInput} hidden accept={fileTypes.join(",")} aria-label={t("Wallpaper file")} onChange={event=>{void chooseFile(event.target.files?.[0]);event.currentTarget.value=""}}/>
        <button type="button" disabled={disabled} onClick={()=>fileInput.current?.click()}>{t("Choose a photo or GIF")}</button>
        <form onSubmit={event=>{event.preventDefault();chooseLink()}}>
          <label htmlFor={urlId}>{t("Image link")}</label>
          <div><input id={urlId} type="url" placeholder="https://" value={address} onChange={event=>setAddress(event.target.value)} required/>
          <button type="submit" disabled={disabled || !address.trim()}>{t("Apply")}</button></div>
        </form>
        <div className="wallpaper-resets"><button type="button" disabled={disabled} onClick={()=>void save({kind:"plain"})}>{t("Plain background")}</button>
          {(lightUrl||darkUrl)&&<button type="button" disabled={disabled} onClick={()=>void save(null)}>{t("Use workspace default")}</button>}</div>
        {notice&&<p role="alert">{t(notice)}</p>}
      </div>
    </ConversationDialog>}
  </>;
}
