"use client";
/* eslint-disable @next/next/no-img-element -- Authenticated message media must bypass the public image optimizer. */
import {useState} from 'react';
import {cleanMessageAttachments,type MessageAttachment} from '../lib/message-attachments';
import {isMessageAudio} from '../lib/message-audio';
import VoiceMessagePlayer from './VoiceMessagePlayer';
export default function MessageMedia({messageId,mediaCount=0,attachments=[],active=true}:{messageId:string;mediaCount?:number;attachments?:MessageAttachment[];active?:boolean}){
 const [preview,setPreview]=useState<string|null>(null);
 void messageId;
 // Attachments are copied into Pacifica when a text arrives; there is nothing to fetch later.
 const files=cleanMessageAttachments(attachments);
 if(!files.length&&!mediaCount)return null;
 return <div className="message-media">
  {!files.length&&<span role="status">{mediaCount===1?"This attachment":"These attachments"} couldn&apos;t be saved.</span>}
  {files.map(file=><div className="message-media-file" key={file.url}>
   {isMessageAudio(file.type)?<VoiceMessagePlayer src={file.url} active={active}/>: /^image\/(jpeg|jpg|png|gif|webp)$/i.test(file.type)?<a href={file.url} target="_blank" rel="noreferrer"><img src={file.url} alt={file.name} loading="lazy" decoding="async" onLoad={()=>{const history=document.querySelector('.message-history');if(history&&history.scrollHeight-history.scrollTop-history.clientHeight<350)history.scrollTop=history.scrollHeight}}/></a>:<div className="message-file-card"><span aria-hidden="true">{file.type==='application/pdf'?'PDF':'FILE'}</span><b>{file.name}</b>{file.type==='application/pdf'&&<button onClick={()=>setPreview(preview===file.url?null:file.url)}>{preview===file.url?'Close preview':'Preview'}</button>}</div>}
   {preview===file.url&&<iframe title={`Preview ${file.name}`} src={file.url} loading="lazy"/>}
   <div className="message-file-actions">{!isMessageAudio(file.type)&&<a href={file.url} target="_blank" rel="noreferrer">Open {file.name}</a>}<a href={`${file.url}${file.url.includes("?")?"&":"?"}download=1`} download={file.name}>Download</a></div>
  </div>)}
 </div>;
}
