import {isProjectId} from './projects.mjs';
import {inventoryKeys,inventoryPin,inventoryHash,INVENTORY_TTL} from './dependency-inventory.mjs';

export function validateEnrollmentRecord(r){
 inventoryKeys(r,['kind','id','fingerprint','status','updatedAt','lastSeen','authorityRevision']);
 const states=r.kind==='native'?['accepted','revoked']:r.kind==='browser'?['pending','approved','accepted','denied','expired','revoked']:[];
 if(!isProjectId(r.id)||!(r.kind==='native'?inventoryPin(r.fingerprint):inventoryHash(r.fingerprint))||!states.includes(r.status)||!Number.isSafeInteger(r.updatedAt)||r.updatedAt<0||!(r.lastSeen===null||Number.isSafeInteger(r.lastSeen)&&r.lastSeen>=0)||r.kind==='native'&&r.lastSeen===null)throw Error('Invalid enrollment evidence.');
 if(r.authorityRevision!==null&&!inventoryHash(r.authorityRevision))throw Error('Invalid enrollment authority binding.');return r;
}
export function enrollmentEvidence(record,present,now,authorityRevision){
 validateEnrollmentRecord(record);
 const participationEvidence=!present?'UNKNOWN':record.status==='revoked'?'REVOKED':record.status!=='accepted'||record.lastSeen===null||record.kind==='browser'&&record.authorityRevision===null?'UNKNOWN':now<record.lastSeen||now-record.lastSeen>=INVENTORY_TTL||record.kind==='browser'&&record.authorityRevision!==authorityRevision?'STALE':'OBSERVED';
 return {...record,participationEvidence,inventory:'UNKNOWN',decommission:'UNKNOWN'};
}
export function validateEnrollmentView(rows){
 if(!Array.isArray(rows)||rows.length>100)throw Error('Enrollment evidence capacity exceeded.');
 const seen=new Set();
 for(const row of rows){
  const {participationEvidence,inventory,decommission,...record}=row;validateEnrollmentRecord(record);
  const key=row.kind+':'+row.id;
  if(seen.has(key)||!['OBSERVED','STALE','REVOKED','UNKNOWN'].includes(participationEvidence)||inventory!=='UNKNOWN'||decommission!=='UNKNOWN'||['OBSERVED','STALE'].includes(participationEvidence)&&(row.status!=='accepted'||row.lastSeen===null)||participationEvidence==='REVOKED'&&row.status!=='revoked')throw Error('Invalid enrollment visibility.');
  seen.add(key);
 }
 return rows;
}
