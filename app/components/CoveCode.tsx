import {useState} from "react";

export default function CoveCode({code}:{code:string}){
  const [status,setStatus]=useState("");
  return <section aria-label="Generated code" style={{minWidth:0,maxWidth:"100%"}}>
    <button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(code);setStatus("Copied")}catch{setStatus("Select the code and copy it manually.")}}}>Copy code</button>
    <small role="status">{status}</small>
    <pre tabIndex={0} style={{overflowX:"auto",maxWidth:"100%",whiteSpace:"pre",userSelect:"text",padding:"0.75rem",borderRadius:"0.5rem",background:"rgba(127,127,127,.12)"}}><code>{code}</code></pre>
  </section>;
}
