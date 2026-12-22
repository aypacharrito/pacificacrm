import {assignmentLine, phoneAssignmentForNumber, phoneAssignmentForLine, phoneAssignmentStorageConfigured} from './phone-assignments';
import {normalizePhone} from './phone-format';
import {telnyxCallHistory, telnyxConfigured, telnyxLoginForWorkspace, type TelnyxCallRecord} from './telnyx';
import type {LineInfo} from './inbound-ad';

export function summarizeCalls(number: string, records: TelnyxCallRecord[]) {
  const inbound = records.filter(r=>r.direction==='inbound' && normalizePhone(r.to)===number);
  const answered = inbound.filter(r=>r.status==='completed' && r.durationSeconds>0).length;
  return {answered, missed: inbound.length-answered};
}

// Use the same number-to-line lookup as the inbound voice webhook. Never dial, forward or expose caller data.
export async function lineInfo(workspace: string, phone: string): Promise<LineInfo> {
  try {
    if (!phoneAssignmentStorageConfigured()) return {route:'unknown'};
    const target = await phoneAssignmentForNumber(phone);
    if (!target || target.workspaceId!==workspace) return {route:'outside'};
    const line = await phoneAssignmentForLine(workspace,target.memberId);
    if (line?.phoneNumber!==phone || line.workspaceId!==workspace) return {route:'incomplete'};
    const login = await telnyxLoginForWorkspace(assignmentLine(target)) ||
      (target.memberId ? await telnyxLoginForWorkspace(workspace) : null);
    const stats = summarizeCalls(phone, await telnyxCallHistory(workspace));
    return {route:login && telnyxConfigured()?'assigned':'incomplete', ...stats};
  } catch {return {route:'unknown'};}
}
