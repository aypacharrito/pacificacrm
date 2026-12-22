// Background checks run at most once a minute; a check the owner asks for (Settings →
// Check for updates) always asks GitHub again unless one ran in the last few seconds.
const AUTOMATIC_GAP_MS = 60000, MANUAL_GAP_MS = 5000;
export function createDesktopUpdater({updater,supported,onState,isBusy,current=''}){
 let state={phase:supported?'idle':'unavailable',version:'',percent:0,message:'',current,checkedAt:0},lastCheck=0;
 const publish=patch=>{state={...state,...patch};onState(state)};
 if(supported){
  // A Windows launcher can exit while Pacifica stays in the tray. Writing to its
  // closed console can raise EPIPE asynchronously. Keep reporting through events.
  updater.logger=null;
  updater.autoDownload=true;updater.autoInstallOnAppQuit=true;updater.allowPrerelease=false;
  updater.on('checking-for-update',()=>publish({phase:'checking',message:''}));
  updater.on('update-available',info=>publish({phase:'downloading',version:info.version,percent:0,checkedAt:Date.now()}));
  updater.on('download-progress',info=>publish({phase:'downloading',percent:Math.round(info.percent)}));
  updater.on('update-not-available',()=>publish({phase:'idle',version:'',percent:0,message:'You are up to date.',checkedAt:Date.now()}));
  updater.on('update-downloaded',info=>publish({phase:'ready',version:info.version,percent:100}));
  updater.on('error',()=>publish({phase:'error',message:'Update could not finish. Try again later.'}));
 }
 return {status:()=>state,check:async({manual=false}={})=>{if(!supported||['checking','downloading','ready'].includes(state.phase)||(state.phase!=='error'&&Date.now()-lastCheck<(manual?MANUAL_GAP_MS:AUTOMATIC_GAP_MS)))return state;lastCheck=Date.now();try{await updater.checkForUpdates()}catch{publish({phase:'error',message:'Update check failed. Try again later.'})}return state},install:()=>{if(state.phase!=='ready')return false;if(isBusy()){publish({message:'Finish your call and save its result before restarting.'});return false}publish({phase:'installing',message:'Installing update and restarting Pacifica…'});try{updater.quitAndInstall(true,true);return true}catch{publish({phase:'error',message:'Restart failed. Try again.'});return false}}};
}
