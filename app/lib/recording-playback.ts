const recordingId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Always use the signed-in workspace's proxy. Recordings without a Telnyx recording ID have no audio to play. */
export function recordingPlaybackPath(id?:string,url?:string){
  const match=recordingId.test(id||"")?id:String(url||"").match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0];
  return match?`/api/phone/recordings?id=${encodeURIComponent(match.toLowerCase())}`:"";
}
