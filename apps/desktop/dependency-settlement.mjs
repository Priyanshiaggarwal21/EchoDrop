import {createHash,randomUUID} from 'node:crypto';
import {isProjectId} from '../../packages/core/projects.mjs';
import {inventoryKeys,inventoryHash,inventoryDate,sameInventoryScope,INVENTORY_TTL} from '../../packages/core/dependency-inventory.mjs';
import {SETTLEMENT_POLICY,OFFLINE_SETTLEMENT_POLICY,validateSettlementRequest,validateDependencyObservation,settlementState,activeDependencies,dependencyKey,pendingDependency,supportedDependency} from '../../packages/core/dependency-settlement.mjs';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const immutable=o=>({id:o.id,projectId:o.projectId,...(o.contextId?{contextId:o.contextId}:{}),sourceFingerprint:o.sourceFingerprint,sourcePrincipalId:o.sourcePrincipalId,hostFingerprint:o.hostFingerprint,authorityRevision:o.authorityRevision,reportNonce:o.reportNonce,reportDigest:o.reportDigest,observedAt:o.observedAt,generatedAt:o.generatedAt,fact:o.fact,hostBinding:o.hostBinding,legacy:o.legacy});
export const emptySettlementJournal=()=>({version:1,observations:[],operations:[]});
export function validateSettlementJournal(j,reports=[]){
 inventoryKeys(j,['version','observations','operations']);if(j.version!==1||!Array.isArray(j.observations)||j.observations.length>1000||!Array.isArray(j.operations)||j.operations.length>1000)throw Error('Settlement audit capacity exceeded.');
 const ids=new Set(),receipts=new Set(),counts=new Map();
 for(const o of j.observations){validateDependencyObservation(o);const receipt=JSON.stringify([o.reportNonce,o.sourceFingerprint,o.fact]),scope=JSON.stringify([o.projectId,o.contextId]);counts.set(scope,(counts.get(scope)??0)+1);if(counts.get(scope)>100||ids.has(o.id)||receipts.has(receipt)||o.digest!==hash(immutable(o)))throw Error('Dependency audit binding corrupt.');ids.add(o.id);receipts.add(receipt);}
 for(const {report:r} of reports)for(const fact of r.facts)if(!j.observations.some(o=>sameInventoryScope(o,r)&&o.reportNonce===r.nonce&&o.sourceFingerprint===r.sourceFingerprint&&o.sourcePrincipalId===r.sourcePrincipalId&&o.hostFingerprint===r.hostFingerprint&&o.authorityRevision===r.authorityRevision&&o.reportDigest===hash(r)&&JSON.stringify(o.fact)===JSON.stringify(fact)))throw Error('Authenticated dependency observation missing from audit.');
 const ops=new Set();for(const op of j.operations){inventoryKeys(op,['id','actorId','requestHash','observationId','at']);if(!isProjectId(op.id)||!isProjectId(op.actorId)||!inventoryHash(op.requestHash)||!ids.has(op.observationId)||!inventoryDate(op.at)||ops.has(op.id))throw Error('Settlement operation corrupt.');ops.add(op.id);}
 for(const o of j.observations)for(const e of o.history)if(e.operationId&&!j.operations.some(op=>op.id===e.operationId&&op.observationId===o.id&&op.actorId===e.actorId))throw Error('Settlement audit operation missing.');
 return j;
}
function append(o,state,reason,now,actorId=null,operationId=null,evidence=null,policyVersion=SETTLEMENT_POLICY){
 if(o.history.length>=50)throw Error('Dependency audit capacity reached; history preserved.');
 const at=new Date(Math.max(now,Date.parse(o.history.at(-1)?.at??o.observedAt))).toISOString();
 o.history.push({sequence:o.history.length+1,at,state,reason,actorId,operationId,policyVersion,evidence});
}
const scoped=(j,q)=>j.observations.filter(o=>sameInventoryScope(o,q));
export async function captureDependencies(j,entry,inspect,{legacy=false,now=Date.now()}={}){
 const r=entry.report;
 for(const fact of r.facts){
  if(j.observations.some(o=>o.reportNonce===r.nonce&&o.sourceFingerprint===r.sourceFingerprint&&JSON.stringify(o.fact)===JSON.stringify(fact)))continue;
  const o={id:randomUUID(),projectId:r.projectId,...(r.contextId?{contextId:r.contextId}:{}),sourceFingerprint:r.sourceFingerprint,sourcePrincipalId:r.sourcePrincipalId,hostFingerprint:r.hostFingerprint,authorityRevision:r.authorityRevision,reportNonce:r.nonce,reportDigest:hash(r),observedAt:entry.receivedAt,generatedAt:r.generatedAt,fact:{...fact},hostBinding:null,legacy,history:[]};
  if(!legacy&&fact.category==='inbound-deliveries'&&fact.state==='inbound-pending')try{o.hostBinding=(await inspect(o))?.binding??null;}catch{/* Unreadable authoritative state never becomes an empty proof. */}
  o.digest=hash(immutable(o));append(o,'OBSERVED',legacy?'legacy-observation':'authenticated-observation',now);
  append(o,pendingDependency(fact)?'UNRESOLVED':'UNKNOWN',pendingDependency(fact)?'pending-dependency':'unsupported-verification',now);
  // A new explicit observation of the same obligation reopens it. History is never replaced.
  const previous=activeDependencies(scoped(j,r)).find(x=>dependencyKey(x)===dependencyKey(o));
  if(previous&&settlementState(previous)!=='INVALIDATED')append(previous,'INVALIDATED','superseded-observation',now);
  j.observations.push(o);
 }
 if(scoped(j,r).length>100)throw Error('Scoped dependency audit capacity exceeded.');
 validateSettlementJournal(j);
}
function current(o,a,reports,now,historical=false){
 if(o.hostFingerprint!==a.hostFingerprint||o.authorityRevision!==a.authorityRevision||!a.devices.some(d=>d.fingerprint===o.sourceFingerprint&&d.principalId===o.sourcePrincipalId&&d.eligible))return 'authority-invalidated';
 if(historical)return supportedDependency(o)?null:'device-evidence-unavailable';
 const e=reports.find(e=>sameInventoryScope(e.report,o)&&e.report.sourceFingerprint===o.sourceFingerprint),r=e?.report;
 if(!r||r.authorityRevision!==a.authorityRevision||r.sourcePrincipalId!==o.sourcePrincipalId||r.hostFingerprint!==a.hostFingerprint||now<Date.parse(e.receivedAt)||now-Date.parse(e.receivedAt)>=INVENTORY_TTL||now<Date.parse(r.generatedAt)-30000||now-Date.parse(r.generatedAt)>=INVENTORY_TTL)return 'device-evidence-unavailable';
 return null;
}
async function verify(o,inspect){
 if(!supportedDependency(o))return {state:'UNKNOWN',reason:'unsupported-verification'};
 try{const proof=await inspect(o);if(!proof)return {state:'UNKNOWN',reason:'host-evidence-unavailable'};
  if(proof.binding!==o.hostBinding)return {state:'UNRESOLVED',reason:'binding-mismatch'};
  if(proof.absent!==true)return {state:'UNRESOLVED',reason:'host-active-or-retained'};
  return {state:'SETTLED',reason:'host-payload-absent'};
 }catch{return {state:'UNKNOWN',reason:'host-evidence-unavailable'};}
}
export async function reconcileSettlements(j,q,a,reports,inspect,now){
 for(const o of activeDependencies(scoped(j,q))){
  const state=settlementState(o),invalid=current(o,a,reports,now,o.history.at(-1).policyVersion===OFFLINE_SETTLEMENT_POLICY);
  if(invalid&&state!=='INVALIDATED')append(o,'INVALIDATED',invalid,now);
  else if(state==='SETTLED'&&(await verify(o,inspect)).state!=='SETTLED')append(o,'INVALIDATED','host-evidence-unavailable',now);
 }
}
export async function settleDependency(j,q,a,reports,inspect,now){
 const request=validateSettlementRequest(q.operation),o=scoped(j,q).find(o=>o.id===request.observationId);
 if(!a.canPlan||!o||o.digest!==request.observationDigest||o.sourceFingerprint!==request.sourceFingerprint||request.authorityRevision!==a.authorityRevision||o.authorityRevision!==request.authorityRevision)throw Error('Settlement scope, observation or current authority mismatch.');
 const historical=request.policyVersion===OFFLINE_SETTLEMENT_POLICY;if(historical&&(!a.local||a.role!=='owner'||!supportedDependency(o)))throw Error('Historical host-only verification requires the current local owner and an authenticated hosted delivery binding.');
 const requestHash=hash([q.projectId,q.contextId??null,request.id,request.observationId,request.observationDigest,request.sourceFingerprint,request.authorityRevision,request.policyVersion]),previous=j.operations.find(op=>op.id===request.id);
 if(previous){if(previous.requestHash!==requestHash||previous.actorId!==a.principalId)throw Error('Settlement operation replay mismatch.');return;}
 if(!activeDependencies(scoped(j,q)).includes(o)||current(o,a,reports,now,historical))throw Error('Settlement observation or device evidence is stale.');
 if(settlementState(o)==='SETTLED')throw Error('Observation already settled; use its exact operation receipt.');
 if(j.operations.length>=1000)throw Error('Settlement operation capacity reached.');
 append(o,'SETTLEMENT_PROPOSED','authorized-request',now,a.principalId,request.id,null,request.policyVersion);
 const result=await verify(o,inspect);
 if(result.state==='SETTLED')append(o,'EVIDENCE_VERIFIED',result.reason,now,a.principalId,request.id,{observationDigest:o.digest,hostBinding:o.hostBinding,claim:'host-managed-payload-absent'},request.policyVersion);
 append(o,result.state,result.reason,now,a.principalId,request.id,null,request.policyVersion);
 j.operations.push({id:request.id,actorId:a.principalId,requestHash,observationId:o.id,at:new Date(now).toISOString()});validateSettlementJournal(j);
}
