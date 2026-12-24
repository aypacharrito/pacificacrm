const KEY="pacifica:reopen-screen";
/** Remembers the screen on display, so a reload the person asked for comes back to it. */
export function rememberScreen(){
  const view=document.querySelector<HTMLElement>("[data-pacifica-workspace]")?.dataset.view;
  // A website tab needs its address too, which is not kept.
  if(view&&view!=="app")try{sessionStorage.setItem(KEY,JSON.stringify({view,at:Date.now()}))}catch{}
}
/** Reads it once. An old note is ignored, so a later visit opens normally. */
export function takeScreen(now=Date.now()){
  try{
    const saved=JSON.parse(sessionStorage.getItem(KEY)||"null");sessionStorage.removeItem(KEY);
    return typeof saved?.view==="string"&&now-saved.at<60_000?saved.view as string:"";
  }catch{return ""}
}
