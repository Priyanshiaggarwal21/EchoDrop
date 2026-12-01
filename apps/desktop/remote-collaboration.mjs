import { randomUUID } from 'node:crypto';
import { isProjectId } from '../../packages/core/projects.mjs';
import { projectRole, teamRole, contextAccess, isManager, cleanName } from '../../packages/core/collaboration.mjs';
import { canPrepare } from '../../packages/core/invitation-drafts.mjs';
import { activePeer, readCertificate, checkKey, openIdentity } from './remote-identity.mjs';

function exact(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !fields.includes(key))) throw Error('Unsupported remote operation.');
}
const currentProject = (data, id, principal) => (data.invitationDrafts ?? []).find(item => item.projectId === id && !item.contextId && !item.teamId && item.recipientId === principal && item.status === 'accepted');
export function reconcileRemote(data) {
  let changed = false;
  for (const draft of data.invitationDrafts ?? []) {
    if (!['offered', 'accepted'].includes(draft.status)) continue;
    const peer = data.remotePeers?.find(peer => peer.fingerprint === draft.targetFingerprint && peer.principalId === draft.recipientId && peer.status === 'active');
    let valid = Boolean(peer && data.principals.some(person => person.id === peer.principalId && person.status === 'active'));
    if (valid) { try { readCertificate(peer.certificate); } catch { valid = false; } }
    if (draft.status === 'offered') valid &&= canPrepare(data, draft.projectId, draft.issuerId, draft.role, draft.contextId, draft.teamId);
    if (draft.status === 'accepted') valid &&= Boolean(projectRole(data, draft.projectId, draft.recipientId)) && (!draft.contextId || contextAccess(data, draft.projectId, draft.contextId, draft.recipientId).canRead);
    if(draft.teamId)valid&&=data.associations.some(a=>a.teamId===draft.teamId&&a.projectId===draft.projectId&&a.status==='active')&&Boolean(currentProject(data,draft.projectId,draft.recipientId))&&(draft.status!=='accepted'||Boolean(teamRole(data,draft.teamId,draft.recipientId)));
    if (draft.contextId) valid &&= Boolean(currentProject(data, draft.projectId, draft.recipientId));
    if (!valid) { draft.status = 'revoked'; draft.updatedAt = new Date().toISOString(); changed = true; }
  }
  return changed;
}
export function remoteStatus(data) {
  const identity = data.remoteIdentity;
  return { identity: identity ? { fingerprint: identity.fingerprint, certificate: identity.certificate, expiresAt: readCertificate(identity.certificate, false).expiresAt } : null,
    peers: (data.remotePeers ?? []).map(peer => ({ principalId: peer.principalId, fingerprint: peer.fingerprint, status: peer.status, displayName: data.principals.find(person => person.id === peer.principalId).displayName, expiresAt: readCertificate(peer.certificate, false).expiresAt })) };
}
export function localRemoteOperation(data, projectId, action, value, protection, visiblePeople, projects) {
  if (!isManager(projectRole(data, projectId, data.localPrincipalId))) throw Error('Project administration required.');
  if (!data.localParticipant || !protection) throw Error('OS-protected participant identity is required.');
  const now = new Date().toISOString();
  if (action === 'create-invitee') {
    exact(value, ['displayName']);
    const person = { version: 1, id: randomUUID(), displayName: cleanName(value.displayName), kind: 'record', status: 'active', createdAt: now, updatedAt: now, metadata: {} };
    data.principals.push(person); data.remoteInvitees ??= []; data.remoteInvitees.push({ projectId, principalId: person.id });
  } else if (action === 'import-identity') {
    exact(value, ['certificate', 'key']);
    if (data.remoteIdentity) throw Error('Identity replacement is disabled. Key rotation requires a separate recovery flow.');
    const cert = readCertificate(value.certificate), key = checkKey(cert.certificate, value.key);
    if (data.remotePeers?.some(peer => peer.fingerprint === cert.fingerprint)) throw Error('This certificate is already a peer identity.');
    data.remoteIdentity = { version: 1, participantId: data.localParticipant.id, certificate: cert.certificate, fingerprint: cert.fingerprint, sealedKey: protection.seal(JSON.stringify({ participantId: data.localParticipant.id, fingerprint: cert.fingerprint, key })) };
  } else if (action === 'repair-identity') {
    exact(value, ['certificate', 'key']);
    const existing = data.remoteIdentity;
    if (!existing) throw Error('An existing identity binding is required.');
    const cert = readCertificate(value.certificate), key = checkKey(cert.certificate, value.key);
    if (cert.fingerprint !== existing.fingerprint || cert.certificate !== existing.certificate || existing.participantId !== data.localParticipant.id) throw Error('Repair requires the original certificate and matching private key. Identity replacement is forbidden.');
    // The transaction already verified the OS-bound participant. No membership or pins change.
    existing.sealedKey = protection.seal(JSON.stringify({ participantId: data.localParticipant.id, fingerprint: cert.fingerprint, key }));
  } else if (action === 'trust-peer') {
    exact(value, ['certificate', 'fingerprint', 'principalId']); openIdentity(data, protection);
    const cert = readCertificate(value.certificate);
    if (value.fingerprint !== cert.fingerprint) throw Error('The independently verified fingerprint does not match.');
    if (!visiblePeople.some(person => person.id === value.principalId && person.kind === 'record' && person.status === 'active')) throw Error('Choose a visible local roster record.');
    data.remotePeers ??= [];
    if (data.remotePeers.length >= 100 || data.remotePeers.some(peer => peer.fingerprint === cert.fingerprint || peer.principalId === value.principalId) || cert.fingerprint === data.remoteIdentity.fingerprint) throw Error('Identity already bound, revoked, or peer limit reached. Automatic relinking is disabled.');
    data.remotePeers.push({ version: 1, certificate: cert.certificate, fingerprint: cert.fingerprint, principalId: value.principalId, status: 'active', createdAt: now, updatedAt: now });
  } else if (action === 'revoke-peer') {
    exact(value, ['fingerprint']);
    const peer = data.remotePeers?.find(item => item.fingerprint === value.fingerprint && item.status === 'active');
    if (!peer) throw Error('Active peer not found.');
    peer.status = 'revoked'; peer.updatedAt = now;
  } else if (action === 'offer' || action === 'revoke') {
    exact(value, ['invitationId']);
    const draft = data.invitationDrafts?.find(item => item.id === value.invitationId && item.projectId === projectId);
    if (!draft || !canPrepare(data, projectId, data.localPrincipalId, draft.role, draft.contextId, draft.teamId)) throw Error('Invitation access denied.');
    if (action === 'revoke') {
      if(draft.revocation?.actorId===data.localPrincipalId)return;
      if (!['offered', 'accepted'].includes(draft.status)) throw Error('Invitation is already terminal.');
      if(draft.teamId&&draft.status==='accepted'){const m=data.teamMembers.find(m=>m.teamId===draft.teamId&&m.principalId===draft.recipientId&&m.status==='active'&&m.metadata.invitationId===draft.id);if(m){if(m.role==='owner'&&data.teamMembers.filter(x=>x.teamId===m.teamId&&x.role==='owner'&&x.status==='active').length===1)throw Error('The final team owner cannot be revoked. Arrange a new owner first.');m.status='removed';m.updatedAt=now;}}
      draft.status = 'revoked'; draft.updatedAt = now; draft.revocation={invitationId:draft.id,actorId:data.localPrincipalId,at:now};return;
    }
    openIdentity(data, protection);
    if (draft.status !== 'prepared' || !(draft.teamId?['member','guest','admin','owner']:['member','guest']).includes(draft.role)) throw Error('Only prepared member/guest invitations can be delivered. Remote administration is not enabled.');
    const peer = data.remotePeers?.find(peer => peer.principalId === draft.recipientId && peer.status === 'active');
    if (!peer) throw Error('Verify and bind the recipient certificate first.'); activePeer(data, peer.fingerprint);
    if (!draft.teamId && isManager(projectRole(data, projectId, draft.recipientId))) throw Error('Use a member/guest roster record for remote invitations; existing owners/admins are protected.');
    if(draft.teamId&&!currentProject(data,projectId,draft.recipientId))throw Error('Accept project access before a team invitation.');
    if (draft.contextId && !currentProject(data, projectId, draft.recipientId)) throw Error('Recipient must accept a project invitation before a context invitation.');
    if (data.invitationDrafts.some(item => item.id !== draft.id && item.projectId === projectId && item.contextId === draft.contextId && item.teamId===draft.teamId && item.recipientId === draft.recipientId && ['offered', 'accepted'].includes(item.status) && !(draft.handover&&item.status==='accepted'&&['member','guest'].includes(item.role)))) throw Error('An active remote invitation already exists for this scope.');
    draft.projectLabel = projects.find(project => project.id === projectId).name;
    if(draft.teamId)draft.teamLabel=data.teams.find(t=>t.id===draft.teamId).displayName;
    if (draft.contextId) draft.contextLabel = data.contexts.find(context => context.id === draft.contextId).name;
    draft.status = 'offered'; draft.targetFingerprint = peer.fingerprint; draft.updatedAt = now;
  } else throw Error('Unsupported remote operation.');
}
export function remoteRequest(data, fingerprint, request, projects, administerTeam) {
  exact(request, ['version', 'action', 'invitationId', 'command']);
  if (request.version !== 1 || !['inbox', 'accept', 'decline', 'access','leave-team','leave-project','manage-team'].includes(request.action)) throw Error('Unsupported remote operation.');
  if (request.command !== undefined && request.action !== 'manage-team') throw Error('Unexpected command.');
  const peer = activePeer(data, fingerprint);
  const own = (data.invitationDrafts ?? []).filter(item => item.targetFingerprint === fingerprint && item.recipientId === peer.principalId && projects.some(project => project.id === item.projectId && !project.archivedAt));
  const publicView = item => ({ id: item.id, projectId: item.projectId, projectName: item.projectLabel, ...(item.contextId ? { contextId: item.contextId, contextName: item.contextLabel } : {}), ...(item.teamId?{teamId:item.teamId,teamName:data.teams.find(t=>t.id===item.teamId)?.displayName??item.teamLabel,handover:item.handover===true}:{}),...(item.accessExpiresAt?{accessExpiresAt:item.accessExpiresAt,purpose:item.purpose}:{}),role: item.role, status: item.status, expiresAt: item.expiresAt });
  if (request.action === 'inbox' || request.action === 'access') {
    if (request.invitationId !== undefined) throw Error('Unsupported remote operation.');
    return own.filter(item => request.action === 'inbox' || (!item.teamId && item.status === 'accepted' && projectRole(data, item.projectId, peer.principalId) && (!item.contextId || contextAccess(data, item.projectId, item.contextId, peer.principalId).canRead))).map(item => {
      const view = publicView(item);
      if (request.action === 'access') view.role = item.role === 'guest' || currentProject(data, item.projectId, peer.principalId)?.role === 'guest' || projectRole(data, item.projectId, peer.principalId) === 'guest' || (item.contextId && contextAccess(data, item.projectId, item.contextId, peer.principalId).contextRole === 'guest') ? 'guest' : 'member';
      return view;
    });
  }
  if (!isProjectId(request.invitationId)) throw Error('Invitation access denied.');
  const draft = own.find(item => item.id === request.invitationId);
  if (!draft) throw Error('Invitation access denied.');
  if (request.action === 'manage-team') {
    if (!draft.teamId || draft.status !== 'accepted' || projectRole(data,draft.projectId,peer.principalId)==='guest' || !currentProject(data, draft.projectId, peer.principalId) || !isManager(teamRole(data, draft.teamId, peer.principalId)) || !administerTeam) throw Error('Current accepted team administration required.');
    if(request.command?.action==='inspect-team') {
      exact(request.command,['action','teamId']);
      if(request.command.teamId!==draft.teamId)throw Error('Team scope mismatch.');
    } else administerTeam(draft.projectId, peer.principalId, draft.teamId, request.command);
    return {...publicView(draft),teamMembers:data.teamMembers.filter(m=>m.teamId===draft.teamId&&m.status==='active').map(m=>({principalId:m.principalId,role:m.role,displayName:data.principals.find(p=>p.id===m.principalId).displayName}))};
  }
  if(request.action==='leave-project'){
    if(draft.teamId||draft.contextId||draft.status!=='accepted')throw Error('Current accepted project access required.');
    const member=data.projectMembers.find(m=>m.projectId===draft.projectId&&m.principalId===peer.principalId&&m.status==='active');
    if(!member||member.role==='owner')throw Error('Project owners must complete an authorized handover before leaving.');
    const contexts=data.contextMembers.filter(m=>m.principalId===peer.principalId&&m.status==='active'&&data.contexts.some(c=>c.id===m.contextId&&c.projectId===draft.projectId));
    if(contexts.some(m=>m.role==='owner')||data.teamMembers.some(m=>m.principalId===peer.principalId&&m.role==='owner'&&m.status==='active'&&data.associations.some(a=>a.projectId===draft.projectId&&a.teamId===m.teamId&&a.status==='active')))throw Error('Resolve context/team ownership before leaving this project.');
    const at=new Date().toISOString();member.status='removed';member.updatedAt=at;for(const m of contexts){m.status='removed';m.updatedAt=at;}
    for(const i of data.invitationDrafts.filter(i=>i.projectId===draft.projectId&&i.recipientId===peer.principalId&&['prepared','offered','accepted'].includes(i.status))){i.status='revoked';i.updatedAt=at;}
    return publicView(draft);
  }
  if(request.action==='leave-team'){if(!draft.teamId||draft.status!=='accepted')throw Error('Accepted team membership required.');const member=data.teamMembers.find(m=>m.teamId===draft.teamId&&m.principalId===peer.principalId&&m.status==='active');if(!member||member.role==='owner')throw Error('Transfer team ownership before leaving.');member.status='removed';member.updatedAt=new Date().toISOString();draft.status='revoked';draft.updatedAt=member.updatedAt;return publicView(draft);}
  // Lost replies are safe to retry, but can never restore a revoked or removed grant.
  const terminal = request.action === 'accept' ? 'accepted' : 'declined';
  if (draft.status === terminal) return publicView(draft);
  if (draft.status !== 'offered' || !canPrepare(data, draft.projectId, draft.issuerId, draft.role, draft.contextId, draft.teamId)) throw Error('Invitation is no longer available.');
  if (request.action === 'accept') {
    if (draft.contextId && !currentProject(data, draft.projectId, peer.principalId)) throw Error('Accept the project invitation first.');
    if(draft.teamId&&!currentProject(data,draft.projectId,peer.principalId))throw Error('Current accepted project access required.');
    const collection = draft.teamId?data.teamMembers:draft.contextId ? data.contextMembers : data.projectMembers;
    const scopeKey = draft.teamId?'teamId':draft.contextId ? 'contextId' : 'projectId', scopeId = draft.teamId??draft.contextId ?? draft.projectId;
    let member = collection.find(item => item[scopeKey] === scopeId && item.principalId === peer.principalId);
    if (member?.status === 'active' && isManager(member.role)) throw Error('Existing ownership/administration cannot be changed by remote acceptance.');
    const now = new Date().toISOString();
    if (member) { member.role = draft.role; member.status = 'active'; member.updatedAt = now; }
    else { member = { version: 1, id: randomUUID(), [scopeKey]: scopeId, principalId: peer.principalId, role: draft.role, status: 'active', createdAt: now, updatedAt: now, metadata: {} }; collection.push(member); }
    if(draft.teamId)member.metadata.invitationId=draft.id;
  }
  if(request.action==='accept'&&draft.handover){const departing=data.teamMembers.find(m=>m.teamId===draft.teamId&&m.principalId===draft.issuerId&&m.status==='active'&&m.role==='owner');if(!departing)throw Error('Team owner changed; request a new handover.');for(const old of data.invitationDrafts.filter(i=>i.id!==draft.id&&i.teamId===draft.teamId&&i.recipientId===draft.recipientId&&i.status==='accepted')){old.status='revoked';old.updatedAt=new Date().toISOString();}departing.role='member';departing.updatedAt=new Date().toISOString();}
  draft.status = terminal; draft.updatedAt = new Date().toISOString();
  return publicView(draft);
}
