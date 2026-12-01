import {isProjectId} from '../../packages/core/projects.mjs';
import {inventoryKeys,inventoryScope,inventoryPin,inventoryDate,sameInventoryScope} from '../../packages/core/dependency-inventory.mjs';

// A protected historical index, not another membership authority or completeness proof.
export function validateRoster(rows){
 if(!Array.isArray(rows)||rows.length>1000)throw Error('Known device capacity exceeded.');
 const seen=new Set();
 for(const r of rows){
  inventoryKeys(r,['projectId','contextId','fingerprint','principalId','provenance','firstObservedAt','lastTrustedObservation']);inventoryScope(r);
  const key=JSON.stringify([r.projectId,r.contextId,r.fingerprint]);
  if(seen.has(key)||!isProjectId(r.principalId)||!inventoryPin(r.fingerprint)||!['scoped-certificate-membership','authenticated-report','authorized-enrollment'].includes(r.provenance)||!inventoryDate(r.firstObservedAt)||(r.lastTrustedObservation!==null&&!inventoryDate(r.lastTrustedObservation)))throw Error('Invalid known device record.');seen.add(key);
 }
 return rows;
}
export function reconcileRoster(data,authority,scope,time){
 validateRoster(data.roster);
 const observe=(device,provenance,at)=>{
  let record=data.roster.find(r=>sameInventoryScope(r,scope)&&r.fingerprint===device.fingerprint);
  if(record&&record.principalId!==device.principalId)throw Error('Known device identity binding changed; evidence withheld.');
  if(!record){record={projectId:scope.projectId,...(scope.contextId?{contextId:scope.contextId}:{}),fingerprint:device.fingerprint,principalId:device.principalId,provenance,firstObservedAt:new Date(time).toISOString(),lastTrustedObservation:null};data.roster.push(record);}
  if(at){record.provenance='authenticated-report';if(!record.lastTrustedObservation||at>record.lastTrustedObservation)record.lastTrustedObservation=at;}
 };
 // Retain scoped historic reports even when a peer no longer appears in authority.
 for(const entry of data.reports.filter(e=>sameInventoryScope(e.report,scope)))observe({fingerprint:entry.report.sourceFingerprint,principalId:entry.report.sourcePrincipalId},'authenticated-report',entry.receivedAt);
 for(const device of authority.devices)observe(device,device.enrollmentOnly?'authorized-enrollment':'scoped-certificate-membership',null);
 validateRoster(data.roster);
 const result=data.roster.filter(r=>sameInventoryScope(r,scope)).sort((a,b)=>a.fingerprint.localeCompare(b.fingerprint));
 if(result.length>100)throw Error('Scoped known device capacity exceeded. Evidence cannot be cleared.');
 return result;
}
