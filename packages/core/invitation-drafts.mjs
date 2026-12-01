import { randomUUID } from 'node:crypto';
import { isProjectId } from './projects.mjs';
import { projectRole, teamRole, contextAccess, isManager } from './collaboration.mjs';

export function canPrepare(data, projectId, actor, role, contextId, teamId) {
  const project = projectRole(data, projectId, actor);
  if(teamId)return !contextId&&Boolean(project)&&project!=='guest'&&data.associations.some(a=>a.teamId===teamId&&a.projectId===projectId&&a.status==='active')&&isManager(teamRole(data,teamId,actor))&&(!['owner','admin'].includes(role)||teamRole(data,teamId,actor)==='owner');
  if (!isManager(project)) return false;
  if (role === 'owner' || role === 'admin') { if (project !== 'owner') return false; }
  if (contextId) {
    const access = contextAccess(data, projectId, contextId, actor);
    if (!access.canManage || ((role === 'owner' || role === 'admin') && access.contextRole !== 'owner')) return false;
  }
  return true;
}
export function validateDrafts(data) {
  if (data.invitationDrafts === undefined) return;
  if (!data.localParticipant || !Array.isArray(data.invitationDrafts)) throw new Error('Invalid invitation draft registry.');
  const ids = new Set(), pending = new Set();
  for (const draft of data.invitationDrafts) {
    if (!draft || draft.version !== 1 || !isProjectId(draft.id) || ids.has(draft.id) || !['prepared', 'offered', 'accepted', 'declined', 'expired', 'revoked'].includes(draft.status) || !['owner', 'admin', 'member', 'guest'].includes(draft.role)) throw new Error('Invalid invitation draft.');
    if(draft.revocation && (draft.status!=='revoked'||draft.revocation.invitationId!==draft.id||
      !data.principals.some(p=>p.id===draft.revocation.actorId)||draft.revocation.at!==draft.updatedAt))throw Error('Invalid invitation revocation receipt.');
    ids.add(draft.id);
    if (['offered', 'accepted', 'declined'].includes(draft.status) || draft.targetFingerprint !== undefined) {
      if (!data.remotePeers?.some(peer => peer.fingerprint === draft.targetFingerprint && peer.principalId === draft.recipientId) || !(draft.teamId?['member','guest','admin','owner']:['member','guest']).includes(draft.role) || typeof draft.projectLabel !== 'string' || draft.projectLabel.length > 120 || (draft.contextId && (typeof draft.contextLabel !== 'string' || draft.contextLabel.length > 120))) throw new Error('Invalid remote invitation binding.');
    }
    const scope = `${draft.projectId}:${draft.contextId ?? ''}:${draft.teamId??''}:${draft.recipientId}`;
    if (['prepared', 'offered'].includes(draft.status)) { if (pending.has(scope)) throw new Error('Duplicate pending invitation.'); pending.add(scope); }
    if (!data.scopes.some(scope => scope.projectId === draft.projectId) || !data.principals.some(person => person.id === draft.issuerId) || !data.principals.some(person => person.id === draft.recipientId) || draft.issuerId === draft.recipientId) throw new Error('Invalid invitation identities.');
    if(draft.teamId&&draft.targetFingerprint!==undefined&&(typeof draft.teamLabel!=='string'||draft.teamLabel.length>120))throw Error('Invalid team label.');
    if(draft.teamId!==undefined&&(!isProjectId(draft.teamId)||draft.contextId||!data.teams.some(t=>t.id===draft.teamId)))throw Error('Invalid team invitation scope.');
    if(draft.handover!==undefined&&(draft.handover!==true||!draft.teamId||draft.role!=='owner'))throw Error('Invalid team handover.');
    if(draft.purpose!==undefined&&(typeof draft.purpose!=='string'||!draft.purpose.trim()||draft.purpose.length>1000))throw Error('Invalid access purpose.');
    if(draft.accessExpiresAt!==undefined&&(!Number.isFinite(Date.parse(draft.accessExpiresAt))||Date.parse(draft.accessExpiresAt)<=Date.parse(draft.createdAt)))throw Error('Invalid access expiry.');
    if (draft.contextId !== undefined && !data.contexts.some(context => context.id === draft.contextId && context.projectId === draft.projectId)) throw new Error('Invalid invitation scope.');
    for (const key of ['createdAt', 'updatedAt', ...(draft.expiresAt === null ? [] : ['expiresAt'])]) if (typeof draft[key] !== 'string' || !Number.isFinite(Date.parse(draft[key])) || new Date(draft[key]).toISOString() !== draft[key]) throw new Error('Invalid invitation timestamp.');
    if (draft.updatedAt < draft.createdAt || (draft.expiresAt !== null && draft.expiresAt <= draft.createdAt)) throw new Error('Invalid invitation expiry.');
  }
}
export function expireDrafts(data, now = Date.now()) {
  let changed = false;
  for(const draft of data.invitationDrafts??[]){
    if(draft.status==='accepted'&&draft.accessExpiresAt&&Date.parse(draft.accessExpiresAt)<=now){if(draft.teamId){const m=data.teamMembers.find(m=>m.teamId===draft.teamId&&m.principalId===draft.recipientId&&m.metadata.invitationId===draft.id&&m.role===draft.role);if(m&&!isManager(m.role)){m.status='removed';m.updatedAt=new Date(now).toISOString();}}draft.status='expired';draft.updatedAt=new Date(now).toISOString();changed=true;}
  }
  for (const draft of data.invitationDrafts ?? []) if (['prepared', 'offered'].includes(draft.status)) {
    if ((draft.expiresAt && Date.parse(draft.expiresAt) <= now)||(draft.accessExpiresAt&&Date.parse(draft.accessExpiresAt)<=now)) { draft.status = 'expired'; changed = true; }
    else if (!canPrepare(data, draft.projectId, draft.issuerId, draft.role, draft.contextId, draft.teamId) || (draft.contextId && (!projectRole(data, draft.projectId, draft.recipientId) || (isManager(draft.role) && !isManager(projectRole(data, draft.projectId, draft.recipientId)))))) { draft.status = 'revoked'; changed = true; }
    if (!['prepared', 'offered'].includes(draft.status)) draft.updatedAt = new Date(Math.max(now, Date.parse(draft.updatedAt))).toISOString();
  }
  return changed;
}
export function mutateDraft(data, projectId, actor, command, visiblePeople, now = Date.now()) {
  if (!data.localParticipant) throw new Error('An OS-protected local identity is required before preparing invitations.');
  data.invitationDrafts ??= [];
  if (command.action === 'revoke-invitation-draft') {
    const draft = data.invitationDrafts.find(item => item.id === command.invitationId && item.projectId === projectId);
    if (!draft || !canPrepare(data, projectId, actor, draft.role, draft.contextId, draft.teamId)) throw new Error('Invitation access denied.');
    if(draft.revocation?.actorId===actor)return;
    if (draft.status !== 'prepared') throw new Error('This invitation draft is already terminal. Create a new draft if needed.');
    draft.status = 'revoked'; draft.updatedAt = new Date(Math.max(now,Date.parse(draft.updatedAt))).toISOString();
    draft.revocation={invitationId:draft.id,actorId:actor,at:draft.updatedAt};return;
  }
  if (!['owner', 'admin', 'member', 'guest'].includes(command.role) || !canPrepare(data, projectId, actor, command.role, command.contextId, command.teamId)) throw new Error('Invitation permission denied.');
  if (!isProjectId(command.recipientId) || command.recipientId === actor || !visiblePeople.some(person => person.id === command.recipientId && person.status === 'active' && person.kind === 'record')) throw new Error('Choose another visible roster record. Names and device sessions cannot establish participant identity.');
  if(command.teamId&&(!projectRole(data,projectId,command.recipientId)||command.contextId))throw Error('Team invitations require existing project membership.');
  if(command.handover&&(command.handover!==true||!command.teamId||command.role!=='owner'||teamRole(data,command.teamId,actor)!=='owner'))throw Error('Only a team owner may propose a handover.');
  if(command.accessExpiresAt!==undefined&&(!command.purpose?.trim()||command.purpose.length>1000||!Number.isFinite(Date.parse(command.accessExpiresAt))||Date.parse(command.accessExpiresAt)<=now||Date.parse(command.accessExpiresAt)>now+30*86400000))throw Error('Purpose-bound access requires a purpose and an expiry within 30 days.');
  if(command.teamId&&['owner','admin'].includes(command.role)&&command.accessExpiresAt)throw Error('Team administrative responsibility cannot expire automatically.');
  if (command.contextId && !projectRole(data, projectId, command.recipientId)) throw new Error('Context drafts require existing project membership.');
  if (command.contextId && isManager(command.role) && !isManager(projectRole(data, projectId, command.recipientId))) throw new Error('Context administration requires project owner/admin permission.');
  if (command.expiresAt !== null && (typeof command.expiresAt !== 'string' || !Number.isFinite(Date.parse(command.expiresAt)) || new Date(command.expiresAt).toISOString() !== command.expiresAt || Date.parse(command.expiresAt) <= now)) throw new Error('Choose a future expiry or no expiry.');
  if (data.invitationDrafts.some(draft => draft.projectId === projectId && draft.contextId === command.contextId && draft.teamId===command.teamId && draft.recipientId === command.recipientId && ['prepared', 'offered'].includes(draft.status))) throw new Error('A pending draft already exists for this person and scope. Revoke it before preparing another.');
  const timestamp = new Date(now).toISOString();
  data.invitationDrafts.push({ version: 1, id: randomUUID(), projectId, issuerId: actor, recipientId: command.recipientId, role: command.role, ...(command.contextId ? { contextId: command.contextId } : {}), ...(command.teamId?{teamId:command.teamId}:{}),...(command.handover?{handover:true}:{}),...(command.accessExpiresAt?{accessExpiresAt:command.accessExpiresAt,purpose:command.purpose.trim()}:{}),status: 'prepared', createdAt: timestamp, updatedAt: timestamp, expiresAt: command.expiresAt });
}
