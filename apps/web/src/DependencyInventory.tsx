import React, {useEffect, useRef, useState} from 'react';
import type {SecureContentBridge} from './ProjectTransfers';
import {inventoryPresentation, settlementOperation} from './inventory-ui.mjs';

export function InventoryEvidence({view,target,busy,onVerify}:{view:any;target:any;busy:boolean;onVerify:(id:string,historical?:boolean)=>void}) {
 const {observations}=inventoryPresentation(view,target);
 return <>
  <p>Checked {new Date(view.checkedAt).toLocaleString()}. Overall dependency completeness: UNKNOWN. Refresh to revalidate current authority and host storage.</p>
  {view.coverage&&<p>Known native devices: {view.coverage.known} · current reports: {view.coverage.currentReports} · missing: {view.coverage.missing} · stale: {view.coverage.stale} · revoked: {view.coverage.revoked}. Browser and unregistered-device coverage: UNKNOWN.</p>}
  {!view.devices.length&&<p>No certificate-bound participants are enumerable in this scope. Unpaired, unenumerated and offline devices may still exist.</p>}
  {view.devices.map((d:any)=><article key={d.fingerprint}>
   <strong>Report: {d.status} · participant {d.principalId}</strong>
   <p style={{overflowWrap:'anywhere'}}>Device fingerprint: {d.fingerprint}</p>
   <p>Participation: {d.participation??'UNKNOWN'} · provenance: {d.provenance??'UNKNOWN'}. First observed: {d.firstObservedAt??'UNKNOWN'}. Last trusted observation: {d.lastTrustedObservation??'UNKNOWN'}.</p>
   {d.settlement?<p>Known dependencies: {d.settlement.knownDependencies} · verified settled: {d.settlement.settled} / {d.settlement.known} · unresolved: {d.settlement.unresolved} · unsupported verification: {d.settlement.unsupported} · invalidated: {d.settlement.invalidated}. Device evidence: {d.settlement.deviceEvidence}. Decommission assessment: {d.settlement.status}; completion: UNKNOWN.</p>:<p>Settlement evidence: UNKNOWN.</p>}
   {d.report?<details><summary>Original report (separate from current settlement)</summary><ReportDetails report={d.report}/></details>:<p>A fresh authorized report is required. Missing, stale or revoked access does not clear historical obligations.</p>}
  </article>)}
  <h6>Enrollment evidence</h6>
  {!view.enrollments?.length&&<p>No enrollment evidence returned. This is not complete device enumeration.</p>}
  {view.enrollments?.map((e:any)=><p key={e.kind+e.id} style={{overflowWrap:'anywhere'}}>{e.kind} · {e.status} · key {e.fingerprint} · participation evidence: {e.participationEvidence}. Inventory: {e.inventory}. Decommission: UNKNOWN.</p>)}
  <p>Browser key observations establish limited participation, not a persistent hardware identity or access to browser files, caches, secrets or OS state.</p>
  <h6>Dependency settlement</h6>
  <p>Verification only checks an already withdrawn hosted inbound delivery and actual absence of its host-managed payload. It does not withdraw files or delete anything. Use Shared files &amp; history to withdraw an eligible transfer first. Recipient caches, source queues, saved files and external copies remain unsupported.</p>
  {!observations.length&&<p>No immutable dependency observations returned. Settlement and completeness remain UNKNOWN.</p>}
  {observations.map(({observation:o,state,supported,canVerify,canVerifyHistorical})=><article key={o.id}>
   <strong>{state} · {o.fact.category} · {o.fact.state}</strong>
   <p style={{overflowWrap:'anywhere'}}>Transfer/record: {o.fact.id}<br/>Observation: {o.id}<br/>Source: {o.sourcePrincipalId} · {o.sourceFingerprint}</p>
   {supported?<button disabled={busy||!canVerify} onClick={()=>onVerify(o.id)}>Verify hosted withdrawal</button>:<p>Verification unsupported: UNKNOWN. Administrative acknowledgement cannot settle this dependency.</p>}
   {canVerifyHistorical&&<button disabled={busy} onClick={()=>onVerify(o.id,true)}>Owner: verify host payload only using historical evidence</button>}
   {canVerifyHistorical&&<p>This verifies only current host payload absence. Offline queues, copies and device departure remain unverified.</p>}
   {supported&&!canVerify&&<p>{state==='SETTLED'?'Previously verified; refresh to recheck current evidence.':'Fresh source evidence with the same authority revision is required. Refresh or have the source publish again.'}</p>}
  </article>)}
  <details><summary>Immutable observation audit (including superseded evidence)</summary>{(view.dependencies??[]).map((o:any)=><section key={o.id}><p>Observation {o.id} · record {o.fact.id} · authority revision {o.authorityRevision}</p><ol>{o.history.map((h:any)=><li key={h.sequence}>{h.at} · {h.state} · {h.reason} · policy {h.policyVersion}{h.operationId?` · operation ${h.operationId}`:''}</li>)}</ol></section>)}</details>
 </>;
}
function ReportDetails({report:r}:{report:any}) {return <><p>Observed {new Date(r.generatedAt).toLocaleString()} · participation: {r.role}<br/>Scope {r.projectId}{r.contextId?` / ${r.contextId}`:' (project only)'}</p><ul>{r.categories.map((c:any)=><li key={c.category}>{c.category}: {c.status}</li>)}</ul>{r.facts.length?<ul>{r.facts.map((f:any)=><li key={f.category+f.id+f.state}>{f.category} · {f.state} · record {f.id}</li>)}</ul>:<p>No obligations observed in the covered categories at collection time. Unsupported categories and other devices remain UNKNOWN.</p>}</>;}
export function DependencyInventory({projectId,target,api,onEvidenceChanged}:{projectId:string;target:any;api:SecureContentBridge;onEvidenceChanged:()=>void}){
 const [view,setView]=useState<any>(null),[receipt,setReceipt]=useState<any>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [pending,setPending]=useState<Record<string,string>|null>(null);
 const generation=useRef(0),inFlight=useRef(false);
 useEffect(()=>{generation.current++;setView(null);setReceipt(null);setPending(null);setError('');setBusy(false);return()=>{generation.current++;};},[projectId,JSON.stringify(target)]);
 async function run(action:'list'|'publish'|'settle',operation?:Record<string,string>){
  if(inFlight.current)return;
  inFlight.current=true;const id=++generation.current;setBusy(true);setError('');
  try{
   const reply=await api.run(projectId,'inventory-'+action,{target,...(operation?{operation}:{})});
   if(id!==generation.current)return;
   if(action==='publish')setReceipt(reply);
   else {inventoryPresentation(reply,target);setView(reply);}
   if(action==='settle')setPending(null);
   onEvidenceChanged();
  }catch{if(id===generation.current){setView(null);setError('Evidence unavailable or authority changed. No settlement is assumed. Refresh scope-admin evidence; the source may need to publish again. For an interrupted verification, retry the same request to recover its receipt.');}}
  finally{inFlight.current=false;if(id===generation.current)setBusy(false);}
 }
 function verify(observationId:string,historical=false){
  try{const operation=settlementOperation(view,target,observationId,crypto.randomUUID(),Date.now(),historical);setPending(operation);void run('settle',operation);}
  catch{setError('This observation is no longer eligible. Refresh and obtain fresh source evidence.');}
 }
 return <section id="project-inventory" tabIndex={-1} aria-label="Device dependency inventory" aria-busy={busy}><h5>Known devices &amp; dependency inventory</h5>
  <p>Publish this device’s scoped observations over its trusted TLS connection. Host refresh reads received reports; it does not wake or scan other devices. Reports expire after five minutes or an authority change.</p>
  {target?.mode==='remote'&&<button disabled={busy} onClick={()=>void run('publish')}>Collect this device &amp; publish to host</button>}
  <button disabled={busy} onClick={()=>void run('list')}>Refresh received reports (scope admins)</button>
  {pending&&<><button disabled={busy} onClick={()=>void run('settle',pending)}>Retry interrupted verification</button><button disabled={busy} onClick={()=>{setPending(null);setView(null);void run('list');}}>Refresh before a new request</button></>}
  {busy&&<p role="status">Checking authenticated dependency evidence…</p>}{error&&<p role="alert">{error}</p>}
  {receipt&&<section><p role="status">Host accepted this device’s scoped report. This is a time-limited observation, not a completeness guarantee.</p><details><summary>Inspect published evidence</summary><ReportDetails report={receipt.report}/></details></section>}
  {view&&<InventoryEvidence view={view} target={target} busy={busy||!!pending} onVerify={verify}/>}
  <p>No cleanup, decommission completion or handover is performed. External services, complete device enumeration, unrecorded copies and other contexts remain UNKNOWN.</p>
 </section>;
}
