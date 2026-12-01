import {isProjectId} from './projects.mjs';
export const ADMIN_POLICY='project-admin-to-member/v1';
export function validateAdministrativeReceipt(r){
 const keys=['id','planId','projectId','actorId','departingId','successorId','authorizationId','authorizationDigest','guard','policy','committedAt','fromRole','toRole','hostAuthorityTransferred'];
 if(!r||Object.keys(r).sort().join()!==keys.sort().join()||!['id','planId','projectId','actorId','departingId','successorId','authorizationId'].every(k=>isProjectId(r[k]))||!['authorizationDigest','guard'].every(k=>/^[a-f0-9]{64}$/.test(r[k]))||r.policy!==ADMIN_POLICY||r.fromRole!=='admin'||r.toRole!=='member'||r.hostAuthorityTransferred!==false||!Number.isFinite(Date.parse(r.committedAt)))throw Error('Invalid administrative receipt.');
 return r;
}
