import { isProjectId } from '../../packages/core/projects.mjs';
// A pinned peer is still an untrusted input source. Never return arbitrary shapes to the UI.
export function validateRemoteReply(result) {
  const validate = item => {
    if (!item || !isProjectId(item.id) || !isProjectId(item.projectId) || !(item.teamId?['owner','admin','member','guest']:['member','guest']).includes(item.role) || !['offered', 'accepted', 'declined', 'expired', 'revoked'].includes(item.status) || typeof item.projectName !== 'string' || item.projectName.length > 120 || (item.contextId !== undefined && (!isProjectId(item.contextId) || typeof item.contextName !== 'string' || item.contextName.length > 120)) || (item.expiresAt !== null && (typeof item.expiresAt !== 'string' || !Number.isFinite(Date.parse(item.expiresAt))))) throw Error('Peer returned an unsupported invitation record.');
    if(item.teamId!==undefined&&(!isProjectId(item.teamId)||item.contextId||typeof item.teamName!=='string'||item.teamName.length>120||typeof item.handover!=='boolean'))throw Error('Invalid team reply.');
    if(item.accessExpiresAt!==undefined&&(!Number.isFinite(Date.parse(item.accessExpiresAt))||typeof item.purpose!=='string'||item.purpose.length>1000))throw Error('Invalid purpose-bound access reply.');
    if(item.teamMembers!==undefined&&(!item.teamId||!Array.isArray(item.teamMembers)||item.teamMembers.length>1000||item.teamMembers.some(m=>!m||!isProjectId(m.principalId)||!['owner','admin','member','guest'].includes(m.role)||typeof m.displayName!=='string'||m.displayName.length>120)))throw Error('Invalid team member reply.');
    return { ...(item.teamMembers?{teamMembers:item.teamMembers.map(m=>({principalId:m.principalId,role:m.role,displayName:m.displayName}))}:{}),...(item.teamId?{teamId:item.teamId,teamName:item.teamName,handover:item.handover}:{}),...(item.accessExpiresAt?{accessExpiresAt:item.accessExpiresAt,purpose:item.purpose}:{}),id: item.id, projectId: item.projectId, projectName: item.projectName, role: item.role, status: item.status, expiresAt: item.expiresAt, ...(item.contextId ? { contextId: item.contextId, contextName: item.contextName } : {}) };
  };
  if (Array.isArray(result)) { if (result.length > 1000) throw Error('Peer response limit exceeded.'); return result.map(validate); }
  return validate(result);
}
