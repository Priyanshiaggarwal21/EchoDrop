import {isProjectId} from './projects.mjs';
export function validateMemberRevocations(rows=[]){
 if(!Array.isArray(rows)||rows.length>500)throw Error('Invalid member revocation journal.');const ids=new Set();
 for(const r of rows){
  const keys=['id','projectId','principalId','actorId','requestDigest','committedAt','scope','departureComplete','hostAuthorityTransferred','invitationIds','contextIds','browserGrantIds'];
  if(r?.guardian){keys.push('guardian');validateDepartureBinding(r.guardian);}
  if(!r||Object.keys(r).sort().join()!==keys.sort().join()||!['id','projectId','principalId','actorId'].every(k=>isProjectId(r[k]))||ids.has(r.id)||!/^[a-f0-9]{64}$/.test(r.requestDigest)||!Number.isFinite(Date.parse(r.committedAt))||(r.guardian?r.scope!=='project-membership'||r.departureComplete!==true:r.scope!=='project-access-only'||r.departureComplete!==false)||r.hostAuthorityTransferred!==false||!['invitationIds','contextIds','browserGrantIds'].every(k=>Array.isArray(r[k])&&r[k].length<=1000&&r[k].every(isProjectId)&&new Set(r[k]).size===r[k].length))throw Error('Invalid member revocation receipt.');ids.add(r.id);
 }
 return rows;
}

export function validateDepartureBinding(g){
 const keys=['policy','planId','planVersion','authorizationId','authorizationDigest','sourceDigest','guard'];
 if(!g||Object.keys(g).sort().join()!==keys.sort().join()||g.policy!=='never-provisioned-project-member/v1'||!['planId','authorizationId'].every(k=>isProjectId(g[k]))||!Number.isSafeInteger(g.planVersion)||g.planVersion<1||!['authorizationDigest','sourceDigest','guard'].every(k=>/^[a-f0-9]{64}$/.test(g[k])))throw Error('Invalid Guardian departure binding.');
 return g;
}
