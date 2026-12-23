"use client";

import {callResultLabel,type CallDetection} from "../lib/call-detection";
import type {AiCallResult} from "../lib/voice-call-results";
import Icon from "./Icon";
import RecordingPlayer from "./RecordingPlayer";
import { useMemo, useState } from "react";
import { cell as csvCell } from "../lib/contact-export";

export type CallLog = CallDetection & AiCallResult & {
  id: string;
  name: string;
  phone: string;
  startedAt: string;
  duration: number;
  outcome: string;
  status: string;
  campaign: string;
  source: string;
  errorCode?: string;
  callSid?: string;
  recordingUrl?: string;
  recordingSid?: string;
  recordingStatus?: string;
  recordingDeletedAt?: string;
  transcript?: string;
  aiSummary?: string;
};

function duration(value: number) { return value < 60 ? `${value}s` : `${Math.floor(value / 60)}m ${value % 60}s`; }
// One formatter for every row: toLocaleString builds a new one on each call.
let startFormat:Intl.DateTimeFormat|undefined;
function startedAt(value:string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Invalid Date";
  return (startFormat ??= new Intl.DateTimeFormat([], { month:"short", day:"numeric", hour:"numeric", minute:"2-digit" })).format(date);
}
const wentThrough=(log:CallLog)=>["completed","interested","appointment set","sold / won"].includes(log.outcome.trim().toLowerCase());

export default function CallLogReport({ logs, leadSpend, callerId, agentName, recordingEnabled, onOpenRecordingSettings }: { logs: CallLog[]; leadSpend:number; callerId: string; agentName:string; recordingEnabled:boolean; onOpenRecordingSettings:()=>void }) {
  const [outcome, setOutcome] = useState("All outcomes");
  const [durationFilter, setDurationFilter] = useState("All durations");
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => logs.filter(log => {
    if (outcome === "Went through" && !wentThrough(log)) return false;
    if (outcome !== "All outcomes" && outcome !== "Went through" && log.outcome !== outcome && callResultLabel(log) !== outcome) return false;
    if (durationFilter === "Under 30 sec" && log.duration >= 30) return false;
    if (durationFilter === "1 minute+" && log.duration < 60) return false;
    return `${log.name} ${log.phone} ${log.status}`.toLowerCase().includes(query.toLowerCase());
  }), [logs, outcome, durationFilter, query]);
  // Reports stays mounted behind the other pages, so its rows are only rebuilt when the calls or filters change.
  const rows = useMemo(() => filtered.map(log => <div className="call-log-row" key={log.id}><span><b>{agentName}</b><small>{log.name}</small></span><span>{startedAt(log.startedAt)}</span><span><em className={`result ${log.outcome.toLowerCase().replaceAll(" ","-")}`}>{callResultLabel(log)}</em><small>{log.detectedResult ? `Detected: ${log.detectedResult}` : log.errorCode || log.status}</small></span><span className="recording-cell">{log.recordingUrl ? <RecordingPlayer key={log.recordingSid||log.recordingUrl} sid={log.recordingSid} url={log.recordingUrl}/> : log.recordingStatus?<em className="recording-processing"><i/>{log.recordingDeletedAt?"Audio deleted after 7 days":/complete/i.test(log.recordingStatus)?"Preparing audio":log.recordingStatus}</em>:<em className="recording-missing">Not recorded</em>}{log.aiSummary&&<details><summary>Cove notes</summary><pre>{log.aiSummary}</pre>{log.transcript&&<p>{log.transcript}</p>}</details>}</span><span>{duration(log.duration)}</span><span>{log.phone}</span></div>), [filtered, agentName]);
  const completed = logs.filter(wentThrough);
  const answerRate = logs.length ? Math.round((completed.length / logs.length) * 100) : 0;
  const shortRate = logs.length ? Math.round((logs.filter(log => log.duration < 15).length / logs.length) * 100) : 0;
  const failedRate = logs.length ? Math.round((logs.filter(log => ["Failed", "Timed out"].includes(log.outcome)).length / logs.length) * 100) : 0;
  const reputationScore = Math.max(0, Math.min(100, 100 - Math.round(shortRate * .35) - Math.round(failedRate * .65)));

  function exportCsv() {
    const rows = [["Agent","Contact","Started","Outcome","Duration","Phone","Status","Call SID"], ...filtered.map(log => [agentName, log.name, log.startedAt, callResultLabel(log), String(log.duration), log.phone, log.status, log.callSid || ""])];
    const csv = rows.map(row => row.map(csvCell).join(",")).join("\n");
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); anchor.download = "pacific-call-log.csv"; anchor.click(); URL.revokeObjectURL(anchor.href);
  }

  return <>
    <div className="report-metrics"><button type="button" aria-pressed={outcome==="All outcomes"} onClick={()=>setOutcome("All outcomes")}><span>All calls</span><b>{logs.length}</b></button><button type="button" aria-pressed={outcome==="Went through"} onClick={()=>setOutcome("Went through")}><span>Went through</span><b>{completed.length}</b><small>{answerRate}% of calls</small></button><article><span>Lead spend</span><b>${leadSpend.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}</b></article><article><span>Number health</span><b className={reputationScore < 70 ? "risk" : "good"}>{logs.length?reputationScore:"—"}</b></article></div>
    <section className="recording-readiness ready"><div><span>Recording</span><b>{recordingEnabled?"Ready":"Available"}</b></div><button type="button" onClick={onOpenRecordingSettings}>Settings</button></section>
    <section className="call-report">
      <header><div><span>Call log</span><b>{filtered.length} results</b></div><button onClick={exportCsv} disabled={!filtered.length}>Export CSV</button></header>
      <div className="report-filters"><label className="report-search"><Icon name="search"/><input type="search" aria-label="Search calls" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search name or phone"/></label><select aria-label="Call outcome" value={outcome} onChange={event => setOutcome(event.target.value)}><option>All outcomes</option>{["Went through","Completed","Interested","Appointment set","Sold / Won","Voicemail","No answer","Busy","Unknown","Fax","Canceled","Rejected","Failed","Timed out"].map(item => <option key={item}>{item}</option>)}</select><select aria-label="Call duration" value={durationFilter} onChange={event => setDurationFilter(event.target.value)}><option>All durations</option><option>Under 30 sec</option><option>1 minute+</option></select></div>
      <div className="call-log-head"><span>Agent / contact</span><span>Time</span><span>Result</span><span>Recording</span><span>Duration</span><span>Number</span></div>
      <div className="call-log-body">{rows}{!filtered.length && <div className="empty-call-log"><b>No matching calls</b></div>}</div>
    </section>
    <section className="reputation-panel"><header><div><span>Number health</span><h2>{callerId||"Caller ID"}</h2></div><strong className={reputationScore < 70 ? "risk" : "good"}>{logs.length?reputationScore+"/100":"—"}</strong></header><div className="reputation-grid"><article><span>Short calls</span><b>{shortRate}%</b></article><article><span>Failed calls</span><b>{failedRate}%</b></article><article><span>Status</span><b>{!logs.length?"No call history":reputationScore<70?"Review":"Healthy"}</b></article></div></section>
  </>;
}
