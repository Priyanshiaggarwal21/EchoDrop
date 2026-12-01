import {createHash} from 'node:crypto';
import {validateRecoveryEvidence} from '../../packages/core/recovery-evidence.mjs';
// Internal collection only. A digest detects changed evidence; it is not a signature or authority grant.
export function recoveryBinding(records,scope,now=Date.now()){
 validateRecoveryEvidence(records,scope);
 return records.map(r=>{
  const created=Date.parse(r.createdAt),verified=Date.parse(r.verifiedAt),expires=Date.parse(r.expiresAt);
  const fresh=r.status==='VERIFIED'&&created<=now&&verified>=created&&verified<=now&&now-verified<86400000&&expires>now;
  return {...r,status:r.status==='VERIFIED'&&!fresh?'STALE':r.status};
 }).sort((a,b)=>a.snapshotId.localeCompare(b.snapshotId));
}
export function recoveryAssessment(records,scope,auth,now=Date.now()){
 const bound=recoveryBinding(records,scope,now);
 const authorized=r=>auth.members.some(m=>m.id===r.principalId&&m.status==='active'&&m.usable&&m.currentIdentityBinding&&['owner','admin'].includes(m.projectRole??m.role));
 const valid=bound.filter(r=>r.status==='VERIFIED'&&authorized(r));
 const status=valid.length?'PASS':bound.length?'BLOCKED':'UNKNOWN';
 return {status,coverage:'metadata-only',completeRecovery:false,reason:valid.length?'metadata-verified-full-recovery-unproven':bound.length?'reverify-recovery-under-current-authority':'create-and-verify-recovery',digest:createHash('sha256').update(JSON.stringify(bound)).digest('hex'),records:bound};
}
