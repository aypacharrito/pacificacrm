type SmsAssignment = { provider:string; phoneNumber:string; smsStatus:string } | null;

/** The inbox and sender use the same readiness decision. History alone is not sending access. */
export function smsReadiness(assignment:SmsAssignment, sendingEnabled:boolean, credentialError="") {
  const base={provider:"telnyx" as const,from:assignment?.phoneNumber||""};
  if(!assignment||assignment.provider!=="telnyx")return {...base,configured:false,code:"number_required",message:"Your number is still being set up."};
  if(assignment.smsStatus!=="registered")return {...base,configured:false,code:"registration_required",message:"Texting turns on once carrier registration for your number is approved."};
  if(!sendingEnabled)return {...base,configured:false,code:"sending_paused",message:"Texting is paused right now."};
  if(credentialError)return {...base,configured:false,code:"credentials_required",message:credentialError};
  return {...base,configured:true,code:"ready",message:"SMS sending enabled"};
}
