import { hasPacificaWorkspaceApiAccess } from "../../../lib/clerk-access";

export const runtime = "nodejs";

export async function GET(){
  if(!(await hasPacificaWorkspaceApiAccess()))return Response.json({error:"Sign in with an active Pacifica plan."},{status:403,headers:{"Cache-Control":"no-store"}});
  return Response.json({
    life:Boolean(process.env.INSURANCE_TOOLKITS_API_KEY && process.env.INSURANCE_TOOLKITS_API_URL),
    propertyCasualty:Boolean(process.env.PERSONAL_LINES_RATER_API_KEY && process.env.PERSONAL_LINES_RATER_API_URL)
  },{headers:{"Cache-Control":"no-store"}});
}
