import {savePhoneAssignment,telephonyGet,telephonySet,type PhoneAssignment} from "./phone-assignments";
import {telnyxConfigured,telnyxTextingStatus,type TelnyxTexting} from "./telnyx";

type Deps={configured:()=>boolean;status:(phoneNumber:string)=>Promise<TelnyxTexting>;save:(assignment:PhoneAssignment)=>Promise<PhoneAssignment>;cacheGet:(key:string)=>Promise<unknown>;cacheSet:(key:string,value:string,seconds:number)=>Promise<void>};
const live:Deps={configured:telnyxConfigured,status:telnyxTextingStatus,save:savePhoneAssignment,cacheGet:telephonyGet,cacheSet:telephonySet};
const cacheKey=(phoneNumber:string)=>`texting:${phoneNumber.replace(/\D/g,"")}`;

/**
 * Texting used to stay "pending" until someone pressed "Mark texting approved", even after Telnyx approved the
 * number. This asks Telnyx instead: when the number is ASSIGNED to a 10DLC campaign the assignment is saved as
 * registered, so sending opens without a button. Telnyx is asked at most once a minute per number.
 */
export async function syncTextingStatus(assignment:PhoneAssignment|null,deps:Deps=live):Promise<{assignment:PhoneAssignment|null;texting:TelnyxTexting|null}>{
  if(!assignment||assignment.smsStatus==="registered"||!deps.configured())return {assignment,texting:null};
  try{
    const cached=await deps.cacheGet(cacheKey(assignment.phoneNumber)).catch(()=>null);
    let texting:TelnyxTexting|null=null;
    if(typeof cached==="string"){try{texting=JSON.parse(cached) as TelnyxTexting}catch{texting=null}}
    if(!texting){
      texting=await deps.status(assignment.phoneNumber);
      await deps.cacheSet(cacheKey(assignment.phoneNumber),JSON.stringify(texting),60).catch(()=>undefined);
    }
    if(!texting.ready)return {assignment,texting};
    const saved=await deps.save({...assignment,smsStatus:"registered",assignedAt:assignment.assignedAt||new Date().toISOString(),assignedBy:assignment.assignedBy||"telnyx-10dlc"});
    return {assignment:saved,texting};
  }catch(error){
    console.error("[texting-sync] Telnyx check failed",{numberLast4:assignment.phoneNumber.slice(-4),error:error instanceof Error?error.message:"unknown"});
    return {assignment,texting:null};
  }
}
