import { deployInfo, isHostedRuntime } from "../lib/hosted-runtime";
import {accessScope} from "../lib/account-access-policy";
import CRMClient from "../CRMClient";
import DashboardFixes from "../components/DashboardFixes";
import { requireChatGPTUser } from "../chatgpt-auth";
import { canPreviewWorkspaceTypes, isPrimaryWorkspaceOwner, isPacificaPlatformOwnerEmail, requirePacificaWorkspacePage } from "../lib/clerk-access";
import { isClerkConfigured } from "../lib/clerk-config";
import { redirect } from "next/navigation";
import {getPlatformFeatures} from "../lib/platform-feature-store";
import {archonWorkspaceUrl,canOpenArchon} from "../lib/archon-owner";

export const dynamic = "force-dynamic";

export default async function DashboardPage(){
  if(isClerkConfigured()){
    const access=await requirePacificaWorkspacePage();
    if(!isPacificaPlatformOwnerEmail(access.email)&&[access.accessMetadata,access.memberMetadata].some(meta=>accessScope(meta||{})!=="full"))redirect("/access-required");
    return <>
      <CRMClient
        key={access.userId+":"+access.accountUserId}
        clerkEnabled
        release={deployInfo().release}
        isOwner={access.role==="owner"||access.role==="manager"}
        isPlatformOwner={isPacificaPlatformOwnerEmail(access.email)}
        workspaceGallery={canPreviewWorkspaceTypes(access)}
        developerAccess={isPrimaryWorkspaceOwner(access)}
        archonOwner={canOpenArchon(access)} privateStudio={canOpenArchon(access)?archonWorkspaceUrl()?.href:undefined}
        featureAccess={await getPlatformFeatures()}
        workspaceId={access.userId}
        currentUserName={access.displayName}
        currentUserEmail={access.email}
        memberId={access.accountUserId}
        userRole={access.role}
      />
      {(access.role==="owner"||access.role==="manager")&&<DashboardFixes workspaceId={access.userId}/>}
    </>;
  }
  if(isHostedRuntime())redirect("/login?error=auth_not_configured");
  await requireChatGPTUser("/dashboard");
  return <CRMClient/>;
}
