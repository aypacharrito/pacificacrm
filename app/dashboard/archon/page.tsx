import { notFound } from "next/navigation";
import { archonWorkspaceUrl, canOpenArchon } from "../../lib/archon-owner";
import { requirePacificaWorkspacePage } from "../../lib/clerk-access";
import { isClerkConfigured } from "../../lib/clerk-config";
import PrivateWorkspace from "./PrivateWorkspace";

export const dynamic = "force-dynamic";

export default async function ArchonPage({searchParams}: {searchParams?: Promise<{run?: string}>} = {}) {
  if (!isClerkConfigured()) notFound();
  const access = await requirePacificaWorkspacePage();
  if (!canOpenArchon(access)) notFound();
  return <PrivateWorkspace workspaceUrl={archonWorkspaceUrl()?.href ?? null} initialRun={(await searchParams)?.run}/>;
}
