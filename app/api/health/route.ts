import { isHostedRuntime, deployInfo } from "../../lib/hosted-runtime";
import { isClerkConfigured } from "../../lib/clerk-config";
import { workspaceRedis, workspaceRedisConfig } from "../../lib/workspace-storage";

export const runtime="nodejs";

/** The uptime check sees only ready/degraded; which services are configured is shown with the scheduler's secret. */
function detailed(request:Request){
  const secret=(process.env.CRON_SECRET||"").trim();
  const given=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!secret||given.length!==secret.length)return false;
  let difference=0;for(let index=0;index<secret.length;index+=1)difference|=secret.charCodeAt(index)^given.charCodeAt(index);
  return difference===0;
}

export async function GET(request:Request){
  let storageReachable=false;
  let lastRunAt:string|null=null;
  let lastRunHealthy:boolean|null=null;
  if(workspaceRedisConfig().url&&workspaceRedisConfig().token){
    try{
      const [ping,heartbeat]=await Promise.all([
        workspaceRedis(["PING"]),
        workspaceRedis(["GET","pacifica:v2:automation:cloud-heartbeat"]),
      ]);
      storageReachable=ping==="PONG";
      if(typeof heartbeat==="string"){
        try{const value=JSON.parse(heartbeat);lastRunAt=typeof value.completedAt==="string"?value.completedAt:null;lastRunHealthy=typeof value.ok==="boolean"?value.ok:null}catch{}
      }
    }catch{}
  }
  const checks={
    app:true,
    clerk:isClerkConfigured(),
    storage:storageReachable||!isHostedRuntime(),
    automation:Boolean(process.env.CRON_SECRET),
    telnyx:Boolean((process.env.TELNYX_API_KEY||"").trim()),
    ai:Boolean(process.env.OPENAI_API_KEY),
    billing:Boolean(process.env.STRIPE_SECRET_KEY),
  };
  const ready=checks.app&&checks.clerk&&checks.storage;
  const {release,...deployment}=deployInfo();
  if(!detailed(request))return Response.json({status:ready?"ready":"degraded",ready,time:new Date().toISOString(),release},{headers:{"Cache-Control":"no-store","X-Pacifica-Release":release}});
  return Response.json({
    status:ready?"ready":"degraded",
    ready,
    checks,
    time:new Date().toISOString(),
    release,
    background:{intervalMinutes:5,lastRunAt,lastRunHealthy},
    deployment,
  },{headers:{"Cache-Control":"no-store","X-Pacifica-Release":release}});
}
