/** Only known per-call failures (busy, unreachable, declined) may advance. Unknown, auth and account errors stop. */
export function voiceFailure(value:unknown){
 const outer=value&&typeof value==='object'?value as Record<string,unknown>:{};
 const inner=outer.error&&typeof outer.error==='object'?outer.error as Record<string,unknown>:outer;
 const code=Number(inner.code)||Number(outer.code)||0;
 const detail=String(inner.message||outer.message||'Phone call failed').replace(/\s+/g,' ').slice(0,320);
 return {message:code?`Phone error ${code}: ${detail}`:detail,advance:[404,408,480,486,603].includes(code)};
}
