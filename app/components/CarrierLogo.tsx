"use client";

import {useState} from "react";

/** The carrier's real logo on a white rounded tile (like an app icon), falling back to its first letter. */
export default function CarrierLogo({id, name, size = 32}: {id: string; name: string; size?: number}) {
  const [failed, setFailed] = useState(false);
  // The public Alta favicon is the parent company's badge. Keep the product wordmark local.
  if (id==='farmers') return <span className="carrier-logo" aria-hidden="true" style={{width:size,height:size,background:'#123c75',color:'#fff',borderRadius:9,display:'grid',placeItems:'center',fontFamily:'Arial, sans-serif',fontSize:size*0.40,fontWeight:700,letterSpacing:'-0.05em'}}>Alta</span>;
  if (failed) return <span className="carrier-logo carrier-logo-letter" aria-hidden="true" style={{width: size, height: size}}>{name.slice(0, 1)}</span>;
  const src=id==='national-general'?'/carriers/natgen.ico':'/api/carriers/logo?id='+encodeURIComponent(id);
  // eslint-disable-next-line @next/next/no-img-element -- served by our own cached route; next/image adds nothing here
  return <span className="carrier-logo" aria-hidden="true" style={{width: size, height: size}}><img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setFailed(true)}/></span>;
}
