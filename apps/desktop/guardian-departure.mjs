import {createHash} from 'node:crypto';
import {assessExecutionReadiness} from './guardian-readiness.mjs';
export const DEPARTURE_POLICY='never-provisioned-project-member/v1';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
// Only the existing queue lock followed by the collaboration lock may call these readers.
// All participating store mutations acquire the collaboration lock before committing.
export function departureCoordinator({collaboration,queue,intentions,testing,content}){
 return async(projectId,operation)=>queue.withDepartureSnapshot(projectId,async jobs=>collaboration.withGuardianDeparture(projectId,async(auth,receipts,commit)=>{
  const sources={intentions:await intentions.departureSnapshot(auth,projectId),testing:await testing.departureSnapshot(auth,projectId),content:await content.departureSnapshot(auth,projectId),queue:jobs};
  const evidence={policy:DEPARTURE_POLICY,projectId,sourceDigest:hash(sources),sources};
  return operation(auth,evidence,receipts,commit);
 }));
}
export function assessRosterDeparture(p,auth,evidence,inventory){
 const blockers=[];const member=auth.members.find(m=>m.id===p.departingId);
 if(p.contextId||p.proposal!=='remove-membership'||p.departingId===auth.localPrincipalId||!['member','guest'].includes(member?.role)||member?.status!=='active')blockers.push('unsupported-membership');
 const provenance=auth.rosterOrigins?.find(r=>r.principalId===p.departingId);
 if(!provenance?.neverProvisioned)blockers.push('device-history-unverified');
 const devices=inventory?.devices.filter(d=>d.principalId===p.departingId)??[];
 if(devices.length||provenance?.deviceBacked)blockers.push('device-decommission-unverified');
 if(devices.some(d=>d.unresolvedDependencies))blockers.push('outstanding-device-dependencies');
 if(devices.some(d=>['MISSING','STALE','REVOKED'].includes(d.status)))blockers.push('device-evidence-unavailable');
 if(!evidence||evidence.policy!==DEPARTURE_POLICY||evidence.projectId!==p.projectId||!evidence.sources||Object.keys(evidence.sources).sort().join()!=='content,intentions,queue,testing'||evidence.sourceDigest!==hash(evidence.sources))blockers.push('authoritative-inventory-unavailable');
 else{
  for(const [source,rows] of Object.entries(evidence.sources)){
   if(!Array.isArray(rows))throw Error('Invalid departure source.');
   if(rows.some(r=>r.participants.includes(p.departingId)&&
     !(source==='queue'&&['Applied','Cancelled'].includes(r.state)&&r.cancelPending===false)&&
     !(source==='content'&&r.resolution==='host-withdrawal')&&
     !(source==='intentions'&&r.resolution==='author-decision')&&
     !(source==='testing'&&['authorized-archive','authorized-room-close'].includes(r.resolution))))blockers.push('outstanding-'+source);
  }
 }
 if(auth.hiddenContexts)blockers.push('restricted-contexts');
 if(auth.contexts.some(c=>c.owners.includes(p.departingId)))blockers.push('context-ownership');
 if(auth.responsibilityItems?.some(r=>r.participants.includes(p.departingId)))blockers.push('membership-responsibilities');
 return {policy:DEPARTURE_POLICY,planId:p.id,projectId:p.projectId,eligible:blockers.length===0,blockers,scope:'project-membership',hostAuthorityTransferred:false};
}
export function authorizeRosterDeparture(p,auth,sources,guard,now){
 if(!auth.local||auth.role!=='owner'||p.initiatorId!==auth.principalId)throw Error('Initiating current host owner required.');
 const assessment=assessRosterDeparture(p,auth,sources.departureEvidence,sources.inventory);
 if(!assessment.eligible)throw Error('Departure blocked: '+assessment.blockers.join(', '));
 const checks=assessExecutionReadiness(p,auth,sources,guard,now).checks;
 // These global recovery/offline assertions remain UNKNOWN. The separate policy proves
 // no EchoDrop device was provisioned and no persisted resource belongs to this roster entry.
 const scoped=new Set(['recovery-capability','recovery-metadata','recovery-selected-files','device-inventory','risk:other-device-queues','risk:access-dependencies']);
 if(checks.some(c=>!scoped.has(c.code)&&c.status!=='PASS'))throw Error('Current independent consent or dependencies are not satisfied.');
 const a=p.authorizations.at(-1);
 return {policy:DEPARTURE_POLICY,planId:p.id,planVersion:p.version,authorizationId:a.id,authorizationDigest:a.digest,sourceDigest:sources.departureEvidence.sourceDigest,guard};
}
