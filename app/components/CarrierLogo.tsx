"use client";

import {useState} from "react";

/** The carrier's real logo on a white rounded tile (like an app icon), falling back to its first letter. */
export default function CarrierLogo({id, name, size = 32}: {id: string; name: string; size?: number}) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="carrier-logo carrier-logo-letter" aria-hidden="true" style={{width: size, height: size}}>{name.slice(0, 1)}</span>;
  // eslint-disable-next-line @next/next/no-img-element -- served by our own cached route; next/image adds nothing here
  return <span className="carrier-logo" aria-hidden="true" style={{width: size, height: size}}><img src={`/api/carriers/logo?id=${encodeURIComponent(id)}`} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setFailed(true)}/></span>;
}
