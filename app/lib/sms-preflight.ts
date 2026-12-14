/** Block avoidable repeat submissions; a carrier's first delivery result is unknowable locally. */
export type SmsDeliveryRecord={status?:string;error_code?:number|null;date_sent?:string;date_created?:string};
export class SmsPreflightError extends Error {
  readonly code="sms_preflight_blocked";
  constructor(message:string){super(`Pacifica blocked this text before sending: ${message}`);this.name="SmsPreflightError"}
}
export function assertSmsDeliveryHistory(messages:SmsDeliveryRecord[],now=Date.now()){
  const ordered=messages.map(message=>({message,time:Date.parse(message.date_sent||message.date_created||"")}))
    .filter(item=>Number.isFinite(item.time)&&["delivered","failed","undelivered"].includes(item.message.status||"")).sort((a,b)=>b.time-a.time);
  const latest=ordered[0];if(!latest||!["failed","undelivered"].includes(latest.message.status||""))return;
  const code=Number(latest.message.error_code);const age=now-latest.time;
  if(age<0)return;
  const day=86400000;
  const failures=ordered.filter(item=>now-item.time<7*day&&["failed","undelivered"].includes(item.message.status||"")&&Number(item.message.error_code)===code).length;
  // Telnyx error codes: 40300 STOP received; 40001/40012 not a textable number; 40005/40006/40008 phone unreachable; 40002-40004/40010 filtering or registration.
  if(code===40300)throw new SmsPreflightError("the recipient opted out. They must opt back in before texting can resume.");
  if([40001,40012].includes(code)&&age<30*day)throw new SmsPreflightError("this destination was reported invalid or unable to receive SMS. Verify or correct the contact number.");
  if([40005,40006,40008].includes(code)&&age<(failures>=2?7*day:day))throw new SmsPreflightError(`this number was recently unreachable${failures>=2?" repeatedly":""}. Repeat texts are paused for ${failures>=2?"7 days":"24 hours"} after the last failure; verify the number by another channel.`);
  if([40002,40003,40004,40010].includes(code)&&age<day)throw new SmsPreflightError("a recent filtering or registration failure needs review. Repeat texts to this number are paused for 24 hours.");
}

/** The same check, read from what Pacifica saved on the contact (Telnyx has no message history to ask). */
export function savedDeliveryRecords(communications:unknown,to:string):SmsDeliveryRecord[]{
  const digits=(value:unknown)=>String(value||"").replace(/\D/g,"").slice(-10);
  if(!Array.isArray(communications))return [];
  return (communications as Array<Record<string,unknown>>)
    .filter(item=>item.channel==="sms"&&item.direction==="outbound"&&digits(item.to)===digits(to))
    .map(item=>({status:String(item.status||""),error_code:Number(item.errorCode)||null,date_created:String(item.sentAt||"")}));
}
