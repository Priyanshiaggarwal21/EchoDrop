import {isProjectId} from './projects.mjs';
import {inventoryKeys,inventoryScope,inventoryHash,inventoryPin,inventoryDate,sameInventoryScope,INVENTORY_STATES,INVENTORY_CATEGORIES} from './dependency-inventory.mjs';

export const OFFLINE_SETTLEMENT_POLICY='historical-host-payload-withdrawal-v1';
export const SETTLEMENT_POLICY='host-delivery-withdrawal-v1';
export const settlementState=o=>o.history.at(-1).state;
export const dependencyKind=f=>f.category==='inbound-deliveries'?(f.state==='inbound-pending'?'host-delivery':'device-cache'):f.category==='outbound-queue'?'device-queue':'device-save';
export const dependencyKey=o=>JSON.stringify([o.projectId,o.contextId,o.sourceFingerprint,o.fact.category,o.fact.id,dependencyKind(o.fact)]);
export const pendingDependency=f=>['pending','withdrawal-pending','inbound-pending','download-incomplete','save-incomplete'].includes(f.state);
export const supportedDependency=o=>o.fact.category==='inbound-deliveries'&&o.fact.state==='inbound-pending'&&o.hostBinding!==null&&!o.legacy;
export function activeDependencies(rows){return [...new Map(rows.map(o=>[dependencyKey(o),o])).values()];}
export function validateSettlementRequest(o){
 inventoryKeys(o,['id','observationId','observationDigest','sourceFingerprint','authorityRevision','policyVersion']);
 if(!isProjectId(o.id)||!isProjectId(o.observationId)||!inventoryHash(o.observationDigest)||!inventoryPin(o.sourceFingerprint)||!inventoryHash(o.authorityRevision)||![SETTLEMENT_POLICY,OFFLINE_SETTLEMENT_POLICY].includes(o.policyVersion))throw Error('Invalid settlement request.');return o;
}
export function validateDependencyObservation(o){
 inventoryKeys(o,['id','digest','projectId','contextId','sourceFingerprint','sourcePrincipalId','hostFingerprint','authorityRevision','reportNonce','reportDigest','observedAt','generatedAt','fact','hostBinding','legacy','history']);inventoryScope(o);
 if(!isProjectId(o.id)||!inventoryHash(o.digest)||!inventoryPin(o.sourceFingerprint)||!inventoryPin(o.hostFingerprint)||!isProjectId(o.sourcePrincipalId)||!inventoryHash(o.authorityRevision)||!isProjectId(o.reportNonce)||!inventoryHash(o.reportDigest)||!inventoryDate(o.observedAt)||!inventoryDate(o.generatedAt)||!(o.hostBinding===null||inventoryHash(o.hostBinding))||typeof o.legacy!=='boolean')throw Error('Invalid immutable dependency observation.');
 inventoryKeys(o.fact,['id','category','state']);
 const allowed={'outbound-queue':['pending','withdrawal-pending','retained-record'],'inbound-deliveries':['inbound-pending','download-incomplete','download-complete'],'save-receipts':['save-incomplete','save-recorded']};
 if(!isProjectId(o.fact.id)||!INVENTORY_CATEGORIES.includes(o.fact.category)||!INVENTORY_STATES.includes(o.fact.state)||!allowed[o.fact.category].includes(o.fact.state)||!Array.isArray(o.history)||o.history.length<2||o.history.length>50)throw Error('Invalid dependency history.');
 const reasons=['authenticated-observation','legacy-observation','pending-dependency','unsupported-verification','authorized-request','host-payload-absent','host-active-or-retained','host-evidence-unavailable','authority-invalidated','device-evidence-unavailable','superseded-observation','binding-mismatch'];
 const transitions={OBSERVED:['UNRESOLVED','UNKNOWN'],UNRESOLVED:['SETTLEMENT_PROPOSED','INVALIDATED'],UNKNOWN:['SETTLEMENT_PROPOSED','INVALIDATED'],SETTLEMENT_PROPOSED:['EVIDENCE_VERIFIED','UNRESOLVED','UNKNOWN'],EVIDENCE_VERIFIED:['SETTLED'],SETTLED:['INVALIDATED'],INVALIDATED:['SETTLEMENT_PROPOSED']};
 let previous;
 for(const [i,e] of o.history.entries()){
  inventoryKeys(e,['sequence','at','state','reason','actorId','operationId','policyVersion','evidence']);
  if(e.sequence!==i+1||!inventoryDate(e.at)||i&&e.at<previous.at||!reasons.includes(e.reason)||![SETTLEMENT_POLICY,OFFLINE_SETTLEMENT_POLICY].includes(e.policyVersion)||!(e.actorId===null||isProjectId(e.actorId))||!(e.operationId===null||isProjectId(e.operationId))||i===0&&e.state!=='OBSERVED'||i>0&&!transitions[previous.state]?.includes(e.state))throw Error('Invalid dependency event.');
  if(e.evidence!==null){inventoryKeys(e.evidence,['observationDigest','hostBinding','claim']);if(e.state!=='EVIDENCE_VERIFIED'||e.evidence.observationDigest!==o.digest||e.evidence.hostBinding!==o.hostBinding||!supportedDependency(o)||e.evidence.claim!=='host-managed-payload-absent')throw Error('Invalid verification evidence.');}
  if(e.state==='EVIDENCE_VERIFIED'&&(e.evidence===null||!e.operationId||!e.actorId)||['SETTLEMENT_PROPOSED','SETTLED'].includes(e.state)&&(!e.operationId||!e.actorId)||e.state==='SETTLED'&&(e.operationId!==previous.operationId||e.actorId!==previous.actorId))throw Error('Unverified settlement.');previous=e;
 }
 if(['SETTLEMENT_PROPOSED','EVIDENCE_VERIFIED'].includes(settlementState(o)))throw Error('Incomplete settlement transaction.');return o;
}
export function settlementReadiness(device,rows){
 const active=activeDependencies(rows.filter(o=>o.sourceFingerprint===device.fingerprint)),known=active.length,settled=active.filter(o=>settlementState(o)==='SETTLED').length;
 const deviceEvidence=['OBSERVED','PARTIAL','BLOCKED'].includes(device.status)?'CURRENT':device.status;
 const unresolved=known-settled,unsupported=active.filter(o=>!supportedDependency(o)).length,invalidated=active.filter(o=>settlementState(o)==='INVALIDATED').length;
 return {policyVersion:SETTLEMENT_POLICY,known,settled,unresolved,unsupported,invalidated,knownDependencies:known===0?'UNKNOWN':unresolved?'UNRESOLVED':'VERIFIED_SETTLED',deviceEvidence,status:unresolved||deviceEvidence!=='CURRENT'?'BLOCKED':'UNKNOWN',exhaustiveCompleteness:'UNKNOWN',unsupportedVerification:'UNKNOWN',decommission:'UNKNOWN'};
}
export function validateSettlementView(rows,scope,devices){
 if(!Array.isArray(rows)||rows.length>100)throw Error('Scoped dependency audit capacity exceeded.');const ids=new Set();
 for(const o of rows){validateDependencyObservation(o);if(!sameInventoryScope(o,scope)||ids.has(o.id)||!devices.some(d=>d.fingerprint===o.sourceFingerprint&&d.principalId===o.sourcePrincipalId))throw Error('Dependency scope/identity mismatch.');ids.add(o.id);}
 for(const d of devices){const expected=settlementReadiness(d,rows);if(JSON.stringify(d.settlement)!==JSON.stringify(expected)||d.unresolvedDependencies!==(expected.unresolved>0))throw Error('Invalid server settlement assessment.');}
 return rows;
}
