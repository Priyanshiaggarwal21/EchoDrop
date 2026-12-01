import {inventoryScope,sameInventoryScope} from '../../packages/core/dependency-inventory.mjs';
import {validateEnrollmentRecord,enrollmentEvidence} from '../../packages/core/inventory-lifecycle.mjs';

export function validateEnrollmentRoster(rows){
 if(!Array.isArray(rows)||rows.length>1000)throw Error('Enrollment roster capacity exceeded.');
 const seen=new Set();
 for(const r of rows){
  inventoryScope(r);const {projectId,contextId,...record}=r;validateEnrollmentRecord(record);
  if(record.kind==='browser'&&contextId!==undefined)throw Error('Browser context inventory unsupported.');
  const key=JSON.stringify([projectId,contextId,record.kind,record.id]);
  if(seen.has(key))throw Error('Duplicate enrollment binding.');seen.add(key);
 }
 return rows;
}
// Reconcile durable source records, not caller events. Missing sources retain history.
export function reconcileEnrollments(data,scope,observations,now,authorityRevision){
 validateEnrollmentRoster(data.enrollments);
 const seen=new Set();
 for(const record of observations){
  validateEnrollmentRecord(record);const key=record.kind+':'+record.id;
  if(seen.has(key))throw Error('Duplicate enrollment observation.');seen.add(key);
  const previous=data.enrollments.find(r=>sameInventoryScope(r,scope)&&r.kind===record.kind&&r.id===record.id);
  if(previous){
   if(previous.fingerprint!==record.fingerprint||record.updatedAt<previous.updatedAt||previous.lastSeen!==null&&(record.lastSeen===null||record.lastSeen<previous.lastSeen)||previous.status==='revoked'&&record.status!=='revoked'||['denied','expired'].includes(previous.status)&&![previous.status,'revoked'].includes(record.status)||previous.status==='accepted'&&!['accepted','revoked'].includes(record.status))throw Error('Enrollment authority regressed; evidence withheld.');
   Object.assign(previous,record);
  }else data.enrollments.push({projectId:scope.projectId,...(scope.contextId?{contextId:scope.contextId}:{}),...record});
 }
 validateEnrollmentRoster(data.enrollments);
 const rows=data.enrollments.filter(r=>sameInventoryScope(r,scope));
 if(rows.length>100)throw Error('Scoped enrollment capacity exceeded.');
 return rows.map(({projectId,contextId,...record})=>enrollmentEvidence(record,seen.has(record.kind+':'+record.id),now,authorityRevision)).sort((a,b)=>(a.kind+a.id).localeCompare(b.kind+b.id));
}
