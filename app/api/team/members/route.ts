import { isHostedRuntime } from "../../../lib/hosted-runtime";
import {clerkClient} from "@clerk/nextjs/server";
import {PACIFICA_ADMIN_EMAILS,emailHasPaidSubscription,getPacificaAccess,isPacificaPlatformOwnerEmail} from "../../../lib/clerk-access";
import {bindingBelongsTo,teamBindingRefusal} from "../../../lib/team-binding";
import {getStripe,stripePlanPrices} from "../../../lib/stripe";
import {pacificaPlans,planSeatLimit,type PacificaPlan} from "../../../lib/plans";
import type Stripe from "stripe";
import {isClerkConfigured} from "../../../lib/clerk-config";
import {readStoredWorkspace,saveWorkspaceChanges} from "../../../lib/workspace-storage";
import {defaultWorkspaceProfile,type WorkspaceTeamMember} from "../../../lib/workspace-profile";
import {forgetClerkUser} from "../../../lib/identity-cache";
import {phoneAssignmentForLine,phoneAssignmentForWorkspace,retireMemberLine} from "../../../lib/phone-assignments";
import {provisionWorkspaceNumber,provisioningAvailable} from "../../../lib/phone-provisioning";

export const runtime="nodejs";

async function manager(){
  if(!isClerkConfigured())return isHostedRuntime()?null:{allowed:true,role:"owner" as const,userId:"local",accountUserId:"local",email:"local"};
  const access=await getPacificaAccess();return access.allowed&&(access.role==="owner"||access.role==="manager")?access:null;
}


const paidStatuses=new Set(["active","trialing"]);

type ClerkUser=Awaited<ReturnType<Awaited<ReturnType<typeof clerkClient>>["users"]["getUser"]>>;
/** Refuses to bind an account that is on another team, runs its own workspace or is a Pacifica admin. */
async function bindingRefusal(user:ClerkUser,workspaceId:string){
  const addresses=user.emailAddresses.map(item=>item.emailAddress.trim().toLowerCase());
  const primary=(user.primaryEmailAddress?.emailAddress||addresses[0]||"").toLowerCase();
  const current=String((user.privateMetadata as {pacificaWorkspaceId?:unknown}).pacificaWorkspaceId||"");
  const here=bindingBelongsTo(current,workspaceId);
  const own=here?null:await readStoredWorkspace(user.id).catch(()=>null);
  return teamBindingRefusal({
    workspaceId,targetId:user.id,currentWorkspace:current,
    protectedAccount:addresses.some(address=>isPacificaPlatformOwnerEmail(address)||PACIFICA_ADMIN_EMAILS.has(address)),
    ownsData:Boolean(own&&(own.leads.length||own.callLogs.length)),
    pays:!here&&Boolean(primary)&&await emailHasPaidSubscription(primary),
  });
}

/**
 * The owner uses one seat. Determine plan from Checkout subscription metadata,
 * then configured Stripe Price IDs, then legacy amounts. Custom sales-approved
 * limits can be stored as pacificaSeatLimit in the owner's Clerk private metadata.
 */
async function workspaceSeatLimit(workspaceId:string){
  if(workspaceId==="local")return pacificaPlans.agency.seatLimit;
  const client=await clerkClient();
  const owner=await client.users.getUser(workspaceId);
  const email=(owner.primaryEmailAddress?.emailAddress||owner.emailAddresses[0]?.emailAddress||"").toLowerCase();
  if(isPacificaPlatformOwnerEmail(email))return Number.MAX_SAFE_INTEGER;
  const override=Number((owner.privateMetadata as {pacificaSeatLimit?:unknown}).pacificaSeatLimit);
  if(Number.isSafeInteger(override)&&override>=1&&override<=10000)return override;
  if(!email)return 1;

  const stripe=getStripe();
  const customers=await stripe.customers.list({email,limit:10});
  let limit=0;
  for(const customer of customers.data){
    const subscriptions=await stripe.subscriptions.list({customer:customer.id,status:"all",limit:100});
    for(const subscription of subscriptions.data){
      if(!paidStatuses.has(subscription.status))continue;
      let plan:PacificaPlan|null=null;
      const fromMetadata=subscription.metadata?.pacifica_plan;
      if(fromMetadata&&Object.prototype.hasOwnProperty.call(pacificaPlans,fromMetadata))plan=fromMetadata as PacificaPlan;
      if(!plan){
        for(const item of subscription.items.data){
          const price:Stripe.Price=item.price;
          const fromPrice=price.metadata?.pacifica_plan;
          if(fromPrice&&Object.prototype.hasOwnProperty.call(pacificaPlans,fromPrice)){plan=fromPrice as PacificaPlan;break;}
          const configured=(Object.keys(stripePlanPrices) as PacificaPlan[]).find(name=>stripePlanPrices[name]===price.id);
          if(configured){plan=configured;break;}
          if(price.currency==="usd"&&price.recurring?.interval==="month"){
            plan=(Object.keys(pacificaPlans) as PacificaPlan[]).find(name=>pacificaPlans[name].monthlyPrice*100===price.unit_amount)||null;
            if(plan)break;
          }
        }
      }
      // Unknown/custom subscriptions default to ten seats until an override
      // is configured. This does not affect existing team access.
      limit=Math.max(limit,plan?planSeatLimit(plan):pacificaPlans.agency.seatLimit);
    }
  }
  return limit||1;
}

async function seatCapacityError(workspaceId:string,roster:WorkspaceTeamMember[]){
  const limit=await workspaceSeatLimit(workspaceId);
  const current=1+roster.filter(item=>item.active).length;
  if(current<limit)return null;
  return Response.json({
    error:`Your plan includes ${limit} user${limit===1?"":"s"}, including you. Upgrade in Settings → Plans & Billing to add more.`,
    upgrade:true,
    seatLimit:limit,
    seatsInUse:current,
  },{status:409});
}

/**
 * Each active teammate gets their own number: a spare one the workspace already has, otherwise a new local number near
 * the workspace's own. Best effort: a teammate without one keeps using the workspace number until it works.
 */
async function giveTeammateNumber(workspaceId:string,member:WorkspaceTeamMember){
  if(!provisioningAvailable()||workspaceId==="local")return "";
  try{
    const owner=await phoneAssignmentForWorkspace(workspaceId).catch(()=>null);
    const {assignment}=await provisionWorkspaceNumber({workspaceId,memberId:member.userId,email:member.email,name:member.name},{phone:owner?.phoneNumber||""},`auto:teammate`);
    return assignment.phoneNumber;
  }catch(error){
    console.error("[team/members] teammate number not ready",{memberLast6:member.userId.slice(-6),error:error instanceof Error?error.message:"unknown"});
    return "";
  }
}

async function teammateNumbers(workspaceId:string,roster:WorkspaceTeamMember[],fillMissing:boolean){
  const numbers:Record<string,string>={};
  let attempts=0;
  for(const member of roster.filter(item=>item.active)){
    const own=await phoneAssignmentForLine(workspaceId,member.userId).catch(()=>null);
    if(own){numbers[member.userId]=own.phoneNumber;continue}
    // Fills in teammates whose number didn't come through when they were added (a few at a time).
    if(fillMissing&&attempts<3){attempts++;const phone=await giveTeammateNumber(workspaceId,member);if(phone)numbers[member.userId]=phone}
  }
  return numbers;
}

export async function GET(){
  const access=await manager();if(!access)return Response.json({error:"Workspace-manager access required"},{status:403});
  const workspace=await readStoredWorkspace(access.userId);const members=workspace?.profile.teamRoster||[];
  const [seatLimit,numbers]=await Promise.all([workspaceSeatLimit(access.userId).catch(()=>0),teammateNumbers(access.userId,members,access.role==="owner")]);
  return Response.json({members,numbers,seatLimit,seatsInUse:1+members.filter(item=>item.active).length},{headers:{"Cache-Control":"no-store"}});
}

export async function POST(request:Request){
  const access=await manager();if(!access)return Response.json({error:"Workspace-manager access required"},{status:403});
  try{
    const body=await request.json() as {action?:"add"|"remove"|"update";email?:string;userId?:string;role?:"manager"|"agent";active?:boolean};
    const action=body.action||"add";const workspace=await readStoredWorkspace(access.userId)||{leads:[],callLogs:[],profile:defaultWorkspaceProfile};let roster=[...workspace.profile.teamRoster];
    if(action==="add"){
      const email=String(body.email||"").trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return Response.json({error:"Enter the teammate’s sign-in email"},{status:400});
      const client=await clerkClient();const result=await client.users.getUserList({emailAddress:[email],limit:1});const user=result.data[0];
      if(!user)return Response.json({error:"That person must create their Pacifica sign-in first, then add the same email here."},{status:404});
      if(user.id===access.accountUserId)return Response.json({error:"The workspace owner is already included."},{status:400});
      const refusal=await bindingRefusal(user,access.userId);if(refusal)return Response.json({error:refusal},{status:409});
      const replacing=roster.find(item=>item.userId===user.id||item.email===email);
      if(!replacing?.active){const full=await seatCapacityError(access.userId,roster);if(full)return full;}
      const role=body.role==="manager"?"manager" as const:"agent" as const;
      await client.users.updateUserMetadata(user.id,{privateMetadata:{...user.privateMetadata,pacificaWorkspaceId:access.userId,pacificaRole:role,pacificaOwnerEmail:access.email}});forgetClerkUser(user.id);
      const name=[user.firstName,user.lastName].filter(Boolean).join(" ")||email;const member:WorkspaceTeamMember={userId:user.id,email,name,role,active:true};
      roster=[...roster.filter(item=>item.userId!==user.id&&item.email!==email),member];
    }else{
      const member=roster.find(item=>item.userId===body.userId);if(!member)return Response.json({error:"Team member not found"},{status:404});
      const client=await clerkClient();const user=await client.users.getUser(member.userId);
      const boundHere=bindingBelongsTo((user.privateMetadata as {pacificaWorkspaceId?:unknown}).pacificaWorkspaceId,access.userId);
      if(action==="remove"){
        if(boundHere){await client.users.updateUserMetadata(member.userId,{privateMetadata:{...user.privateMetadata,pacificaWorkspaceId:"",pacificaRole:"",pacificaOwnerEmail:""}});forgetClerkUser(member.userId);}
        roster=roster.filter(item=>item.userId!==member.userId);
      }else{
        const role=body.role==="manager"?"manager" as const:"agent" as const;const active=body.active!==false;
        if(active){const refusal=await bindingRefusal(user,access.userId);if(refusal)return Response.json({error:refusal},{status:409});}
        else if(!boundHere)return Response.json({error:"That person has left this team."},{status:409});
        if(active&&!member.active){const full=await seatCapacityError(access.userId,roster);if(full)return full;}
        await client.users.updateUserMetadata(member.userId,{privateMetadata:{...user.privateMetadata,pacificaWorkspaceId:active?access.userId:"",pacificaRole:active?role:"",pacificaOwnerEmail:active?access.email:""}});forgetClerkUser(member.userId);
        roster=roster.map(item=>item.userId===member.userId?{...item,role,active}:item);
      }
    }
    const profile={...workspace.profile,teamRoster:roster,teamMembers:roster.filter(item=>item.active).map(item=>item.name)};await saveWorkspaceChanges(access.userId,workspace,{...workspace,profile});
    // Numbers follow seats: a paused or removed teammate's number goes back to the workspace as a spare.
    const before=new Map(workspace.profile.teamRoster.map(item=>[item.userId,item.active]));
    for(const member of workspace.profile.teamRoster)if(member.active&&!roster.some(item=>item.userId===member.userId&&item.active))await retireMemberLine(access.userId,member.userId).catch(()=>null);
    for(const member of roster)if(member.active&&!before.get(member.userId))await giveTeammateNumber(access.userId,member);
    const numbers=await teammateNumbers(access.userId,roster,false);
    return Response.json({ok:true,members:roster,numbers,seatLimit:await workspaceSeatLimit(access.userId).catch(()=>0),seatsInUse:1+roster.filter(item=>item.active).length});
  }catch(error){return Response.json({error:error instanceof Error?error.message:"Unable to update team"},{status:500})}
}
