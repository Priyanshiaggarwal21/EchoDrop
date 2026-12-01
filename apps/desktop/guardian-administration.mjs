import {assessExecutionReadiness} from './guardian-readiness.mjs';
import {ADMIN_POLICY} from '../../packages/core/guardian-administration.mjs';
export function authorizeAdministrativeStepDown(p,auth,sources,guard,now){
 if(p.proposal!=='administrative-step-down'||p.contextId||auth.role!=='owner'||p.initiatorId!==auth.principalId||p.departingId===auth.localPrincipalId)throw Error('Only the initiating current owner may execute a project administrative step-down; host departure is forbidden.');
 const departing=auth.members.find(m=>m.id===p.departingId&&m.status==='active'),successor=auth.members.find(m=>m.id===p.successorId&&m.status==='active');
 if(departing?.role!=='admin'||!successor?.usable||!['admin','owner'].includes(successor.role))throw Error('Requires an existing project admin and a currently authorized administrative successor.');
 const a=p.authorizations?.at(-1);if(!a||a.requesterId!==auth.principalId)throw Error('Current owner authorization required.');
 const readiness=assessExecutionReadiness(p,auth,sources,guard,now);
 // This permission reduction retains membership, content and host authority. It makes no recovery/offline-departure claim.
 const limited=new Set(['recovery-capability','recovery-metadata','recovery-selected-files','device-inventory','risk:other-device-queues','risk:access-dependencies','risk:saved-copy']);
 if(readiness.checks.some(c=>!limited.has(c.code)&&c.status!=='PASS'))throw Error('Administrative consent or known dependency checks are not satisfied.');
 return {policy:ADMIN_POLICY,authorizationId:a.id,authorizationDigest:a.digest,guard,fromRole:'admin',toRole:'member',hostAuthorityTransferred:false};
}
