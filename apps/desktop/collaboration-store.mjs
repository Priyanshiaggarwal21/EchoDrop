import {receiveMigrationChunks} from './migration-chunks.mjs';
import {inspectApplication,receiveApplicationPages} from './migration-application.mjs';
import {digest as migrationDigest} from './migration-standby.mjs';
import {migrationOperation,validateMigrationState,validateOffer,contentWriteFence,assertAuthorityAvailable,verifyPinTicket,migrationWire,migrationTarget,finishVerification} from './host-migration.mjs';
import {guardianAuthority,guardianSourceRevision} from './guardian-authority.mjs';
import fs from 'node:fs/promises';
import { contentAuthority } from './content-authorization.mjs';
import path from 'node:path';
import { randomUUID,createHash } from 'node:crypto';
import { isProjectId } from '../../packages/core/projects.mjs';
import { ROLES, isManager, cleanName, projectRole, teamRole, contextAccess, validateCollaboration } from '../../packages/core/collaboration.mjs';

import { validateRemote, openIdentity, activePeer } from './remote-identity.mjs';
import { reconcileRemote, remoteStatus, localRemoteOperation, remoteRequest } from './remote-collaboration.mjs';
import { bindLocalParticipant } from './participant-identity.mjs';
import { validateDrafts, expireDrafts, mutateDraft, canPrepare } from '../../packages/core/invitation-drafts.mjs';

const base = () => { const now = new Date().toISOString(); return { version: 1, id: randomUUID(), createdAt: now, updatedAt: now, metadata: {}, status: 'active' }; };
const touch = record => { record.updatedAt = new Date(Math.max(Date.now(), Date.parse(record.updatedAt))).toISOString(); };
function requireManager(role) { if (!isManager(role)) throw new Error('Owner or admin permission is required for this scope.'); }
function allowedRole(actorRole, role, previous) {
  if (!ROLES.includes(role)) throw new Error('Invalid membership role.');
  requireManager(actorRole);
  if (actorRole !== 'owner' && ([role, previous].some(value => value === 'owner' || value === 'admin'))) throw new Error('Only an owner can manage owner or admin roles.');
}
const commandFields = {
  'prepare-invitation-draft': ['recipientId', 'role', 'contextId', 'teamId', 'expiresAt','accessExpiresAt','purpose','handover'], 'revoke-invitation-draft': ['invitationId'],
  'create-team': ['displayName'], 'associate-team': ['teamId'], 'unlink-team': ['teamId'], 'rename-team': ['teamId', 'displayName'], 'leave-team': ['teamId'],
  'add-project-member': ['principalId', 'displayName', 'role'], 'change-project-member': ['principalId', 'role', 'remove','operationId','authorityRevision'],
  'add-team-member': ['teamId', 'principalId', 'displayName', 'role'], 'change-team-member': ['teamId', 'principalId', 'role', 'remove'],
  'create-context': ['name', 'purpose'], 'edit-context': ['contextId', 'name', 'purpose'],
  'add-context-member': ['contextId', 'principalId', 'role'], 'change-context-member': ['contextId', 'principalId', 'role', 'remove'],
};
export function validateCommand(command) {
  if (!command || typeof command !== 'object' || Array.isArray(command) || !Object.hasOwn(commandFields, command.action) || Object.keys(command).some(key => key !== 'action' && !commandFields[command.action].includes(key))) throw new Error('Unsupported collaboration command.');
  for (const key of ['principalId', 'teamId', 'contextId', 'recipientId', 'invitationId']) if (key in command && !isProjectId(command[key])) throw new Error('Invalid scope or person ID.');
  if ('remove' in command && command.remove !== true) throw new Error('Invalid removal request.');
  if (command.remove && 'role' in command) throw new Error('Choose a role change or removal, not both.');
  if(('operationId' in command||'authorityRevision' in command)&&(!command.remove||!isProjectId(command.operationId)||!/^[a-f0-9]{64}$/.test(command.authorityRevision)))throw Error('Removal requires an operation ID and current authority revision.');
  return command;
}

// Multiple controllers can reopen the same registry within the desktop process.
const activeTransactions = new Map();

export function createCollaborationStore(file, getProjects, io = fs, protection) {
  const absolute = path.resolve(file);
  const registryKey = process.platform === 'win32' ? absolute.toLowerCase() : absolute;
  function enqueue(operation) {
    const previous = activeTransactions.get(registryKey) ?? Promise.resolve();
    const result = previous.then(operation);
    const settled = result.then(cleanup, cleanup);
    activeTransactions.set(registryKey, settled);
    function cleanup() {
      if (activeTransactions.get(registryKey) === settled) activeTransactions.delete(registryKey);
    }
    return result;
  }
  async function load() {
    let raw;
    try { if ((await io.stat(file)).size > 16 * 1024 * 1024) throw new Error('Registry is too large.'); raw = await io.readFile(file, 'utf8'); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const actor = { ...base(), displayName: 'Local administrator', kind: 'local' };
      return { version: 1, localPrincipalId: actor.id, principals: [actor], scopes: [], teams: [], projectMembers: [], teamMembers: [], contexts: [], contextMembers: [], associations: [] };
    }
    try { const data = validateCollaboration(JSON.parse(raw)); validateDrafts(data); validateRemote(data); validateMigrationState(data); return data; }
    catch { throw new Error('Collaboration data is corrupt or uses an unsupported version. Access is blocked and the original file is preserved. Restore a valid copy before continuing.'); }
  }
  async function write(data) {
    validateCollaboration(data); validateDrafts(data); validateRemote(data); validateMigrationState(data);
    const serialized = JSON.stringify(data, null, 2);
    if (Buffer.byteLength(serialized) > 16 * 1024 * 1024) throw new Error('Collaboration storage has reached its supported size.');
    await io.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      const handle = await io.open(temp, 'wx', 0o600);
      try { await handle.writeFile(serialized, 'utf8'); await handle.sync(); } finally { await handle.close(); }
      await io.rename(temp, file);
    } finally { await io.unlink(temp).catch(() => {}); }
  }
  function applyRevocation(data,registry,projectId,actor,command,guardian){
      const revision=()=>guardianSourceRevision(guardianAuthority(data,registry.projects,null,projectId,undefined));
      const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');

        requireManager(projectRole(data,projectId,actor));const requestDigest=digest({projectId,actor,operationId:command.operationId,principalId:command.principalId,authorityRevision:command.authorityRevision,...(guardian?{guardian}:{})}),prior=(data.memberRevocations??[]).find(r=>r.id===command.operationId);
        if(prior){if(prior.projectId!==projectId||prior.actorId!==actor||prior.requestDigest!==requestDigest)throw Error('Revocation retry does not match the durable receipt.');return structuredClone(prior);}
        if(command.authorityRevision!==revision())throw Error('Revocation consent is stale. Refresh current authority before removal.');
        if((data.memberRevocations??[]).length>=500)throw Error('Revocation receipt capacity reached.');
        const invitationIds=[],contextIds=[...new Set(data.contextMembers.filter(m=>m.principalId===command.principalId&&m.status==='active'&&data.contexts.some(c=>c.id===m.contextId&&c.projectId===projectId)).map(m=>m.contextId))];
        // Reuse existing invitation revocation before the role mutation. All changes share this atomic write.
        for(const draft of data.invitationDrafts??[])if(draft.projectId===projectId&&!draft.teamId&&(draft.recipientId===command.principalId||draft.issuerId===command.principalId&&['prepared','offered'].includes(draft.status))&&['prepared','offered','accepted'].includes(draft.status)){
          if(draft.status==='prepared')mutateDraft(data,projectId,actor,{action:'revoke-invitation-draft',invitationId:draft.id},snapshot(data,projectId,actor).directory);
          else {if(actor!==data.localPrincipalId)throw Error('Native owner authorization required to revoke remote grants.');localRemoteOperation(data,projectId,'revoke',{invitationId:draft.id},protection,snapshot(data,projectId,actor).directory,registry.projects);}
          invitationIds.push(draft.id);
        }
        mutate(data,projectId,actor,command);
        const browserGrantIds=[];for(const g of data.browserGrants??[])if(g.projectId===projectId&&g.principalId===command.principalId&&g.status==='active'){g.status='revoked';browserGrantIds.push(g.principalId);}
        const revocationReceipt={id:command.operationId,projectId,principalId:command.principalId,actorId:actor,requestDigest,committedAt:new Date().toISOString(),scope:guardian?'project-membership':'project-access-only',departureComplete:Boolean(guardian),hostAuthorityTransferred:false,invitationIds,contextIds,browserGrantIds:[...new Set(browserGrantIds)],...(guardian?{guardian}: {})};
        data.memberRevocations??=[];data.memberRevocations.push(revocationReceipt);

        return structuredClone(revocationReceipt);
  }
  function run(projectId, actorId, command) {
    return enqueue(async () => {
      if (!isProjectId(projectId)) throw new Error('Invalid project ID.');
      if (command) validateCommand(command);
      const registry = await getProjects();
      if (registry.readOnly) throw new Error('The project registry needs recovery before collaboration access can be changed.');
      if (!registry.projects.some(project => project.id === projectId)) throw new Error('Project not found.');
      if(registry.projects.find(p=>p.id===projectId)?.archivedAt)throw Error('Project is archived.');
      const data = await load();
      const actor = actorId ?? data.localPrincipalId;
      if(command)assertAuthorityAvailable(data,projectId);
      if(command?.teamId)for(const a of data.associations.filter(a=>a.teamId===command.teamId))assertAuthorityAvailable(data,a.projectId);
      let initialized = bindLocalParticipant(data, protection);
      initialized = expireDrafts(data) || initialized;
      initialized = reconcileRemote(data) || initialized;
      if (!data.scopes.some(scope => scope.projectId === projectId)) {
        if (actorId !== null) throw new Error('Project access denied.');
        // Additive enrollment of an existing local project, never re-grant removed members.
        data.scopes.push({ ...base(), projectId });
        data.projectMembers.push({ ...base(), projectId, principalId: actor, role: 'owner' }); initialized = true;
      }
      if (!projectRole(data, projectId, actor)) throw new Error('Project access denied. Device approval is not project membership.');
      let revocationReceipt;
      const revision=()=>guardianSourceRevision(guardianAuthority(data,registry.projects,null,projectId,undefined));
      const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
      if(command?.operationId){revocationReceipt=applyRevocation(data,registry,projectId,actor,command);      }else if (command?.action === 'prepare-invitation-draft' || command?.action === 'revoke-invitation-draft') mutateDraft(data, projectId, actor, command, snapshot(data, projectId, actor).directory);
      else if (command) mutate(data, projectId, actor, command);
      initialized = expireDrafts(data) || initialized;
      initialized = reconcileRemote(data) || initialized;
      if (command || initialized) await write(data);
      return {...snapshot(data, projectId, actor),authorityRevision:revision(),...(revocationReceipt?{revocationReceipt:structuredClone(revocationReceipt),revocationEffective:!projectRole(data,projectId,revocationReceipt.principalId)}:{})};
    });
  }
  // Same serialization queue and atomic file as local membership. No remote operation can
  // select a local actor or invoke executeAs; TLS supplies the verified certificate pin.
  function secureTransaction(operation) {
    return enqueue(async () => {
      const registry = await getProjects();
      if (registry.readOnly) throw new Error('Project registry requires recovery.');
      const data = await load(); const before = JSON.stringify(data); bindLocalParticipant(data, protection);
      if (!data.localParticipant || !protection) throw new Error('Protected identity required.');
      expireDrafts(data); reconcileRemote(data);
      const result = await operation(data, registry.projects);
      expireDrafts(data); reconcileRemote(data);
      // Persist lifecycle reconciliation even on read; write is atomic with acceptance.
      if (JSON.stringify(data) !== before || operation.persist) await write(data);
      return result;
    });
  }
  function nativeTeams(command) {
    return enqueue(async () => {
      const registry = await getProjects();
      if (registry.readOnly) throw Error('Project registry requires recovery before managing teams.');
      const data = await load();
      let changed = false;
      if (command !== undefined) {
        if (!command || typeof command !== 'object' || Array.isArray(command)
          || Object.keys(command).sort().join(',') !== 'displayName,requestId') throw Error('Unsupported team creation request.');
        if (!isProjectId(command.requestId)) throw Error('Invalid team creation request ID.');
        const displayName = cleanName(command.displayName, 'Team name');
        const previous = data.teams.find(team => team.metadata?.createRequestId === command.requestId);
        if (previous) {
          if (previous.displayName !== displayName || teamRole(data, previous.id, data.localPrincipalId) !== 'owner')
            throw Error('Team creation retry conflicts with its original request.');
        } else {
          if (data.teams.length >= 500) throw Error('Maximum number of local teams reached.');
          const team = { ...base(), displayName, metadata: { createRequestId: command.requestId } };
          data.teams.push(team);
          data.teamMembers.push({ ...base(), teamId: team.id, principalId: data.localPrincipalId, role: 'owner' });
          changed = true;
        }
      }
      if (changed) await write(data);
      const local = data.localPrincipalId;
      return { teams: data.teams.filter(team => team.status === 'active' && teamRole(data, team.id, local))
        .map(team => ({ id: team.id, displayName: team.displayName, role: teamRole(data, team.id, local),
          projects: data.associations.filter(link => link.teamId === team.id && link.status === 'active'
            && projectRole(data, link.projectId, local) && registry.projects.some(project => project.id === link.projectId))
            .map(link => ({ id: link.projectId, name: registry.projects.find(project => project.id === link.projectId).name ?? 'Project',
              archived: Boolean(registry.projects.find(project => project.id === link.projectId).archivedAt) })) })) };
    });
  }
  return {
    nativeTeamDirectory: () => nativeTeams(),
    createStandaloneTeam: command => nativeTeams(command),
    revocationHistory:(fingerprint,projectId)=>secureTransaction((data,projects)=>{
      const a=guardianAuthority(data,projects,fingerprint,projectId,undefined);return a.canPlan?structuredClone((data.memberRevocations??[]).filter(r=>r.projectId===projectId)):[];
    }),
    migrationHistory:(fingerprint,projectId)=>secureTransaction((data,projects)=>{
      const auth=guardianAuthority(data,projects,fingerprint,projectId,undefined);if(auth.role!=='owner')return [];
      const events=[];for(const r of data.hostMigrations?.records??[])if(r.offer.statement.projectId===projectId)for(const [i,h] of r.history.entries())events.push({id:r.offer.statement.id,version:'stage:'+i,at:new Date(h.at).toISOString(),action:'migration-preparation',status:h.status,actorId:h.actorId});
      for(const r of data.hostMigrations?.records??[])if(r.offer.statement.projectId===projectId)for(const f of r.contentFences??[])events.push({id:r.offer.statement.id,version:'content-fence:'+f.statement.sequence,at:new Date(f.statement.at).toISOString(),action:'migration-content-fence',status:f.statement.state==='paused'?'Paused':'Active',actorId:data.localPrincipalId});
      for(const r of data.hostMigrationPeerReceipts??[])if(r.decision.projectId===projectId)events.push({id:r.decision.transactionId,version:'peer:'+r.decision.peerFingerprint,at:new Date(r.decision.at).toISOString(),action:'migration-peer-decision',status:r.decision.decision});
      for(const r of data.hostMigrationAcceptances??[])if(r.localProjectId===projectId&&r.installation?.receipt)events.push({id:r.offer.statement.id,version:'metadata-installed',at:r.installation.receipt.appliedAt,action:'migration-metadata-installed',status:'metadata-restored',actorId:r.installation.receipt.principalId});
      return structuredClone(events);
    }),
    migrationInstallationPreview:(projectId,id)=>secureTransaction((data,projects)=>{
      const auth=guardianAuthority(data,projects,null,projectId,undefined);if(!auth.local||auth.role!=='owner')throw Error('Current local owner required.');
      const entry=(data.hostMigrationAcceptances??[]).find(r=>r.localProjectId===projectId&&r.offer.statement.id===id),i=entry?.installation;
      if(!i)throw Error('Stage the authenticated metadata package first.');const p=projects.find(p=>p.id===projectId);
      return {sourceProjectId:entry.offer.statement.projectId,destinationProjectId:projectId,transactionId:id,epoch:entry.offer.statement.epoch,scope:'display-metadata-only',authorityTransferred:false,fields:Object.entries(i.request.patch).map(([field,after])=>({field,before:p[field],after}))};
    }),
    installMigrationState:(projectId,id,commitMetadata,metadataHistory)=>secureTransaction(async(data,projects)=>{
      assertAuthorityAvailable(data,projectId);
      if(!isProjectId(id))throw Error('Invalid installation transaction.');const auth=guardianAuthority(data,projects,null,projectId,undefined);
      if(!auth.local||auth.role!=='owner'||!auth.canPlan)throw Error('Current local owner required.');
      const entry=(data.hostMigrationAcceptances??[]).find(r=>r.localProjectId===projectId&&r.offer.statement.id===id),i=entry?.installation;
      if(data.migrationAborts?.some(a=>a.statement.id===id))throw Error('Migration participation cancelled.');
      if(!i)throw Error('Prepare and confirm the scoped state installation first.');
      // Registry receipt and metadata commit atomically. Reconcile it before attempting another write.
      const prior=(await metadataHistory(projectId,auth)).find(r=>r.operationId===i.request.id);
      if(prior){i.receipt=await commitMetadata(i.request,auth);return {receipt:structuredClone(i.receipt),replayed:true,authorityTransferred:false,scope:'display-metadata-only'};}
      if(i.receipt)throw Error('Committed installation receipt missing from project registry.');
      const s=validateOffer(entry.offer);activePeer(data,s.oldFingerprint);if(openIdentity(data,protection).fingerprint!==s.newFingerprint||(data.hostMigrationAcceptances??[]).some(r=>r.offer.statement.projectId===s.projectId&&r.offer.statement.oldFingerprint===s.oldFingerprint&&r.offer.statement.epoch>s.epoch))throw Error('Successor identity or epoch changed.');
      i.receipt=await commitMetadata(i.request,auth);return {receipt:structuredClone(i.receipt),replayed:false,authorityTransferred:false,scope:'display-metadata-only'};
    }),
    migrationApplication:(fingerprint,q,stores)=>secureTransaction((data,projects)=>{
      if(!['migration-fetch-application','migration-fetch-page','migration-fetch-chunk'].includes(q?.action))throw Error('Invalid application migration request.');
      return migrationWire(data,projects,protection,fingerprint,q,stores);
    }),
    migrationTarget:(projectId,id,kind)=>secureTransaction((data,projects)=>({offer:migrationTarget(data,projects,protection,projectId,id,kind).offer})),
    async verifyMigration(projectId,id,kind,network,endpoints){
      const {offer}=await this.migrationTarget(projectId,id,kind),nonce=randomUUID();
      const source=(action,fields={})=>network.query(offer.statement.oldFingerprint,endpoints.host,endpoints.port,{version:1,action,offer,nonce,...fields});
      const application=async()=>receiveApplicationPages(await source('migration-fetch-application'),offer,nonce,page=>source('migration-fetch-page',{page}));
      const reply=kind==='stage-application'?await application():kind==='stage-graph'?await source('migration-fetch-graph'):await network.verifyCandidate(projectId,id,endpoints.successorHost,endpoints.successorPort,nonce,await source('migration-check-pin'));
      if(kind==='stage-application'&&reply.parts?.content?.some(item=>item.chunks)){
        const inspect=()=>secureTransaction(async(data,projects)=>{
          const entry=migrationTarget(data,projects,protection,projectId,id,kind);
          await inspectApplication(reply,entry,nonce);
          if(entry.application&&entry.application.receipt.manifestDigest!==migrationDigest(reply.manifest))throw Error('Application snapshot rebound.');
        });
        await inspect();
        const requests=new Map(reply.parts.content.filter(r=>r.chunks).map((r,i)=>[r.record.id,{...r,tickets:reply.tickets[i],recordDigest:migrationDigest(r.record)}]));
        await receiveMigrationChunks(file,protection,reply,async binding=>{
          await this.migrationTarget(projectId,id,kind);
          const r=requests.get(binding.id),index=binding.index;
          return network.query(offer.statement.oldFingerprint,endpoints.host,endpoints.port,{version:1,action:'migration-fetch-chunk',offer,nonce,slot:{...binding,sha:r.chunks[index],recordDigest:r.recordDigest},signature:r.tickets[index]});
        });
        const current=await application();
        await secureTransaction(async(data,projects)=>{
          await inspectApplication(current,migrationTarget(data,projects,protection,projectId,id,kind),nonce);
          if(migrationDigest(current.manifest)!==migrationDigest(reply.manifest))throw Error('Source changed during chunk staging.');
        });
      }
      if(kind==='verify-pin'){
        const current=await source('migration-check-pin');
        return secureTransaction((data,projects)=>{
          const entry=migrationTarget(data,projects,protection,projectId,id,kind);
          verifyPinTicket(current,entry.offer,entry.decision.peerFingerprint,nonce);
          return finishVerification(data,projects,protection,projectId,id,kind,reply,nonce);
        });
      }
      return secureTransaction((data,projects)=>finishVerification(data,projects,protection,projectId,id,kind,reply,nonce));
    },
    hostMigration:(fingerprint,projectId,action,value)=>secureTransaction((data,projects)=>migrationOperation(data,projects,protection,fingerprint,projectId,action,value)),
    withProjectAdministration: (projectId,operation) => secureTransaction((data,projects)=>{
      assertAuthorityAvailable(data,projectId);
      const project=projects.find(p=>p.id===projectId);if(!project||!isManager(projectRole(data,projectId,data.localPrincipalId)))throw Error('Current project administrator required.');
      return operation({project,principalId:data.localPrincipalId,role:projectRole(data,projectId,data.localPrincipalId)});
    }),
    withInventoryAuthority: (fingerprint, projectId, contextId, operation) => secureTransaction((data, projects) => {
      assertAuthorityAvailable(data,projectId);
      const a=guardianAuthority(data,projects,fingerprint,projectId,contextId);
      // Uses the existing accepted-invitation and current membership checks. Pairing alone grants nothing.
      const hostFingerprint=openIdentity(data,protection).fingerprint;
      const devices=(data.remotePeers??[]).filter(p=>data.projectMembers.some(m=>m.projectId===projectId&&m.principalId===p.principalId)&&(!contextId||data.contextMembers.some(m=>m.contextId===contextId&&m.principalId===p.principalId))).map(p=>{let eligible=false;try{eligible=contentAuthority(data,projects,p.fingerprint,projectId,contextId).canWrite;}catch{}return{fingerprint:p.fingerprint,principalId:p.principalId,eligible};}).sort((a,b)=>a.fingerprint.localeCompare(b.fingerprint));
      const deviceBindings=(data.remotePeers??[]).map(p=>({fingerprint:p.fingerprint,principalId:p.principalId,status:p.status}));
      return operation({...a,authorityRevision:guardianSourceRevision(a),hostFingerprint,devices,deviceBindings,role:contextId?contextAccess(data,projectId,contextId,a.principalId).contextRole:projectRole(data,projectId,a.principalId)});
    }),
    // Identity-only entry for the Testing Lab capability store. This grants NO content membership.
    withTestingGuestIdentity: (fingerprint, projectId, contextId, operation) => secureTransaction((data, projects) => {
      assertAuthorityAvailable(data,projectId);
      const owner=guardianAuthority(data,projects,null,projectId,contextId);
      if(projectRole(data,projectId,data.localPrincipalId)!=='owner'||!owner.canPlan)throw Error('Active project owner required.');
      const peer=fingerprint===null?null:activePeer(data,fingerprint);
      const peers=fingerprint===null?(data.remotePeers??[]).flatMap(p=>{try{activePeer(data,p.fingerprint);return [{id:p.principalId,fingerprint:p.fingerprint}];}catch{return [];}}):[];
      return operation({principalId:peer?.principalId??data.localPrincipalId,fingerprint,ownerId:data.localPrincipalId,ownerRevision:owner.authorityRevision,canInvite:fingerprint===null,peers});
    }),
    withGuardianDeparture:(projectId,operation)=>secureTransaction(async(data,projects)=>{
      assertAuthorityAvailable(data,projectId);
      const auth=guardianAuthority(data,projects,null,projectId,undefined);
      if(!auth.local||auth.role!=='owner')throw Error('Current host owner required.');
      return operation(auth,structuredClone((data.memberRevocations??[]).filter(r=>r.projectId===projectId&&r.guardian)),(command,guardian)=>{
        validateCommand(command);
        if(command.principalId===data.localPrincipalId||!auth.rosterOrigins?.some(r=>r.principalId===command.principalId&&r.neverProvisioned))throw Error('Device-backed and original-host departure is unsupported.');
        return applyRevocation(data,{projects},projectId,auth.principalId,command,guardian);
      });
    }),
    withGuardianAdministration:(fingerprint,projectId,operation)=>secureTransaction(async(data,projects)=>{
      assertAuthorityAvailable(data,projectId);
      const auth=guardianAuthority(data,projects,fingerprint,projectId,undefined);
      if(auth.role!=='owner')throw Error('Current project owner required.');
      const receipts=(data.administrativeReceipts??[]).filter(r=>r.projectId===projectId);
      return operation(auth,receipts,receipt=>{
        if(receipt.projectId!==projectId||receipt.actorId!==auth.principalId||receipt.departingId===data.localPrincipalId||projectRole(data,projectId,receipt.departingId)!=='admin'||!['owner','admin'].includes(projectRole(data,projectId,receipt.successorId)))throw Error('Administrative transition scope changed.');
        if((data.administrativeReceipts??[]).some(r=>r.id===receipt.id||r.planId===receipt.planId))throw Error('Administrative operation already bound.');
        if((data.administrativeReceipts??[]).length>=500)throw Error('Administrative receipt capacity reached.');
        mutate(data,projectId,auth.principalId,{action:'change-project-member',principalId:receipt.departingId,role:'member'});
        data.administrativeReceipts??=[];data.administrativeReceipts.push(structuredClone(receipt));
        return structuredClone(receipt);
      });
    }),
    administrativeHistory:(fingerprint,projectId)=>secureTransaction((data,projects)=>{const auth=guardianAuthority(data,projects,fingerprint,projectId,undefined);if(!auth.canPlan)throw Error('Administrator required.');return structuredClone((data.administrativeReceipts??[]).filter(r=>r.projectId===projectId));}),
    withGuardianAuthority: (fingerprint, projectId, contextId, operation) => secureTransaction((data, projects) => {assertAuthorityAvailable(data,projectId);return operation(guardianAuthority(data, projects, fingerprint, projectId, contextId));}),
    // Internal only: enrollment verifies key possession and serializes approval/revocation.
    browserMembership: (projectId, device, action) => secureTransaction((data, projects) => {
      if (!projects.some(p=>p.id===projectId) || !isManager(projectRole(data,projectId,data.localPrincipalId))) throw Error('Project administrator required.');
      if (!/^[a-f0-9]{64}$/.test(device.fingerprint)) throw Error('Invalid browser identity.');
      data.browserGrants ??= [];
      let grant=data.browserGrants.find(g=>g.fingerprint===device.fingerprint);
      if(action==='access'||action==='accepted-request'){
        assertAuthorityAvailable(data,projectId);
        if(action==='accepted-request'&&(!device.inviteId||grant?.acceptanceId!==device.inviteId))return 'missing';
        if(!grant||grant.projectId!==projectId||grant.status!=='active'||!projectRole(data,projectId,grant.principalId))return 'revoked';
        if(grant.expiresAt<=Date.now())return 'expired';
        contentAuthority(data,projects,'browser:'+device.fingerprint,projectId);
        return 'active';
      }
      if (action==='accept') {
        assertAuthorityAvailable(data,projectId);
        if(grant?.acceptanceId===device.inviteId && device.inviteId && grant.projectId===projectId && grant.status==='active' && grant.expiresAt>Date.now() && projectRole(data,projectId,grant.principalId))return grant;
        if(device.approvalRevision!==guardianSourceRevision(guardianAuthority(data,projects,null,projectId,undefined))) throw Error('Enrollment approval is stale. Approve the current project again.');
        if (grant) { if(grant.projectId!==projectId || grant.status!=='active' || !projectRole(data,projectId,grant.principalId)) throw Error('Browser grant terminal.'); if(grant.expiresAt<=Date.now()){if(device.status!=='approved'||!device.inviteId||grant.acceptanceId===device.inviteId)throw Error('Fresh approval required.');grant.expiresAt=Date.now()+86400000;grant.acceptanceId=device.inviteId;} return grant; }
        const person={...base(),displayName:cleanName(device.name),kind:'record'};
        data.principals.push(person);
        data.projectMembers.push({...base(),projectId,principalId:person.id,role:'member'});
        grant={acceptanceId:device.inviteId,fingerprint:device.fingerprint,projectId,principalId:person.id,status:'active',expiresAt:Date.now()+86400000};data.browserGrants.push(grant);
      } else if(action==='revoke') {
        if(grant && grant.projectId!==projectId) throw Error('Wrong project.');
        if(grant) {grant.status='revoked';const member=data.projectMembers.find(m=>m.projectId===projectId&&m.principalId===grant.principalId);if(member){for(const cm of data.contextMembers.filter(m=>m.principalId===grant.principalId&&data.contexts.some(c=>c.id===m.contextId&&c.projectId===projectId))){cm.status='removed';touch(cm);}member.status='removed';touch(member);}}
      } else throw Error('Invalid browser membership action.');
      return grant;
    }),
    withContentAuthority: (fingerprint, projectId, contextId, operation) => secureTransaction((data, projects) => {assertAuthorityAvailable(data,projectId);return operation({...contentAuthority(data, projects, fingerprint, projectId, contextId),contentWriteFence:contentWriteFence(data,projectId)});}),
    remoteStatus: () => secureTransaction(data => remoteStatus(data)),
    remoteCredentials: () => secureTransaction(data => ({ ...openIdentity(data, protection), peers: (data.remotePeers ?? []).filter(peer => peer.status === 'active').map(peer => ({ certificate: peer.certificate, fingerprint: peer.fingerprint })) })),
    remotePeer: fingerprint => secureTransaction(data => ({ certificate: activePeer(data, fingerprint).certificate })),
    remoteLocal: (projectId, action, value) => secureTransaction((data, projects) => {
      if (!projects.some(project => project.id === projectId && !project.archivedAt)) throw new Error('Project not found.');
      if(!['revoke','revoke-peer'].includes(action))assertAuthorityAvailable(data,projectId);
      localRemoteOperation(data, projectId, action, value, protection, snapshot(data, projectId, data.localPrincipalId).directory, projects);
      return remoteStatus(data);
    }),
    remoteRequest: (fingerprint, request) => secureTransaction((data, projects) => {
      if(['migration-fetch-graph','migration-pin-probe','migration-check-pin'].includes(request?.action))return migrationWire(data,projects,protection,fingerprint,request);
      const draft=data.invitationDrafts?.find(i=>i.id===request?.invitationId);
      if(draft&&!['inbox','access'].includes(request.action)){
       assertAuthorityAvailable(data,draft.projectId);
       if(draft.teamId)for(const a of data.associations.filter(a=>a.teamId===draft.teamId))assertAuthorityAvailable(data,a.projectId);
      }
      return remoteRequest(data, fingerprint, request, projects, (projectId, actor, teamId, command) => {
      validateCommand(command);
      if (!['rename-team', 'change-team-member'].includes(command.action) || command.teamId !== teamId) throw Error('Unsupported team administration scope.');
      // New ownership requires explicit invitation acceptance, not a direct role assignment.
      if (command.role === 'owner') throw Error('Ownership requires an accepted handover.');
      mutate(data, projectId, actor, command);
    });}),
    snapshot: projectId => run(projectId, null),
    execute: (projectId, command) => command ? run(projectId, null, command) : Promise.reject(new Error('A collaboration command is required.')),
    // Internal authorization entry points; deliberately absent from the preload/IPC API.
    snapshotAs: (projectId, actorId) => { if (!isProjectId(actorId)) return Promise.reject(new Error('Invalid actor.')); return run(projectId, actorId); },
    executeAs: (projectId, actorId, command) => { if (!isProjectId(actorId) || !command) return Promise.reject(new Error('Invalid actor or command.')); return run(projectId, actorId, command); },
  };
}

function snapshot(data, projectId, actor) {
  const memberView = member => { const person = data.principals.find(person => person.id === member.principalId); return { ...member, displayName: person.displayName, kind: person.kind }; };
  const members = data.projectMembers.filter(member => member.projectId === projectId).map(memberView);
  const associated = data.associations.filter(link => link.projectId === projectId && link.status === 'active');
  const teams = data.teams.filter(team => associated.some(link => link.teamId === team.id) && teamRole(data, team.id, actor)).map(team => ({ ...team, role: teamRole(data, team.id, actor), members: data.teamMembers.filter(member => member.teamId === team.id).map(memberView) }));
  const contexts = data.contexts.filter(context => context.projectId === projectId && contextAccess(data, projectId, context.id, actor).canRead).map(context => ({ ...context, access: contextAccess(data, projectId, context.id, actor), members: data.contextMembers.filter(member => member.contextId === context.id).map(memberView) }));
  const visiblePeople = new Set([actor, ...(data.remoteInvitees ?? []).filter(entry => entry.projectId === projectId).map(entry => entry.principalId), ...members.map(member => member.principalId), ...teams.flatMap(team => team.members.map(member => member.principalId)), ...contexts.flatMap(context => context.members.map(member => member.principalId))]);
  return { revocationReceipts:isManager(projectRole(data,projectId,actor))?structuredClone((data.memberRevocations??[]).filter(r=>r.projectId===projectId)):[], localParticipant: data.localParticipant ? { id: data.localParticipant.id, principalId: data.localParticipant.principalId, createdAt: data.localParticipant.createdAt } : null,
    invitationDrafts: (data.invitationDrafts ?? []).filter(draft => draft.projectId === projectId && canPrepare(data, projectId, actor, draft.role, draft.contextId, draft.teamId)).map(draft => ({ ...draft, recipientName: data.principals.find(person => person.id === draft.recipientId).displayName })),
    actor: data.principals.find(person => person.id === actor), projectId, role: projectRole(data, projectId, actor), members, teams, contexts,
    availableTeams: isManager(projectRole(data, projectId, actor)) ? data.teams.filter(team => isManager(teamRole(data, team.id, actor)) && !associated.some(link => link.teamId === team.id)) : [],
    directory: data.principals.filter(person => visiblePeople.has(person.id)), restrictedTeams: associated.length - teams.length };
}
function mutate(data, projectId, actor, command) {
  const role = projectRole(data, projectId, actor);
  const requireTeam = () => {
    if (!role || role === 'guest') throw Error('Internal project membership required.');
    if (!data.associations.some(link => link.projectId === projectId && link.teamId === command.teamId && link.status === 'active')) throw new Error('Team is not associated with this project.');
    const access = teamRole(data, command.teamId, actor); requireManager(access); return access;
  };
  const requireContext = () => {
    const access = contextAccess(data, projectId, command.contextId, actor);
    if (!access.canManage) throw new Error('Context access denied. Explicit context and project administration rights are required.');
    // The less privileged role wins across the two scopes.
    return role === 'owner' && access.contextRole === 'owner' ? 'owner' : 'admin';
  };
  const newPerson = () => {
    if (command.principalId) {
      if (command.displayName !== undefined) throw new Error('Choose an existing person or create a record.');
      const person = data.principals.find(person => person.id === command.principalId && person.status === 'active');
      const visible = snapshot(data, projectId, actor).directory.some(person => person.id === command.principalId);
      if (!person || !visible) throw new Error('Choose a person visible in this project or its associated teams.');
      return person.id;
    }
    const person = { ...base(), displayName: cleanName(command.displayName, 'Display name'), kind: 'record',metadata:{continuityOrigin:'host-roster/v1'} };
    data.principals.push(person); return person.id;
  };
  function add(collection, scopeKey, scopeId, access, personId) {
    const previous = collection.find(member => member[scopeKey] === scopeId && member.principalId === personId);
    allowedRole(access, command.role, previous?.status === 'active' ? previous.role : undefined);
    if (previous?.status === 'active') throw new Error('This person already has active membership in this scope.');
    if (previous) { previous.role = command.role; previous.status = 'active'; touch(previous); }
    else collection.push({ ...base(), [scopeKey]: scopeId, principalId: personId, role: command.role });
  }
  function change(collection, scopeKey, scopeId, access) {
    const member = collection.find(member => member[scopeKey] === scopeId && member.principalId === command.principalId && member.status === 'active');
    if (!member) throw new Error('Active membership not found in this scope.');
    allowedRole(access, command.remove ? member.role : command.role, member.role);
    if (member.role === 'owner' && (command.remove || command.role !== 'owner') && collection.filter(item => item[scopeKey] === scopeId && item.status === 'active' && item.role === 'owner').length === 1) throw new Error('The final active owner cannot be removed or demoted.');
    if (scopeKey !== 'teamId' && member.principalId === data.localPrincipalId && (command.remove || command.role !== 'owner')) throw new Error('The local administrator must remain an owner until authenticated account recovery is available.');
    if (scopeKey === 'projectId' && (command.remove || !isManager(command.role))) {
      for (const grant of data.contextMembers.filter(item => item.principalId === member.principalId && item.status === 'active' && data.contexts.some(context => context.id === item.contextId && context.projectId === projectId))) {
        if (grant.role === 'owner' && data.contextMembers.filter(item => item.contextId === grant.contextId && item.status === 'active' && item.role === 'owner' && item.principalId !== member.principalId && isManager(projectRole(data, projectId, item.principalId))).length === 0) throw new Error('Assign another context owner before removing or demoting this project member.');
        if (command.remove) { grant.status = 'removed'; touch(grant); }
      }
    }
    if (command.remove) member.status = 'removed'; else member.role = command.role;
    touch(member);
  }
  switch (command.action) {
    case 'create-team': {
      requireManager(role);
      const team = { ...base(), displayName: cleanName(command.displayName, 'Team name') }; data.teams.push(team);
      data.teamMembers.push({ ...base(), teamId: team.id, principalId: actor, role: 'owner' });
      data.associations.push({ ...base(), projectId, teamId: team.id }); break;
    }
    case 'associate-team': {
      requireManager(role); requireManager(teamRole(data, command.teamId, actor));
      const link = data.associations.find(link => link.projectId === projectId && link.teamId === command.teamId);
      if (link) { if (link.status === 'active') throw new Error('Team is already associated.'); link.status = 'active'; touch(link); }
      else data.associations.push({ ...base(), projectId, teamId: command.teamId }); break;
    }
    case 'unlink-team': {
      requireManager(role);
      const link = data.associations.find(link => link.projectId === projectId && link.teamId === command.teamId && link.status === 'active');
      if (!link) throw new Error('Team association not found.'); link.status = 'removed'; touch(link); break;
    }
    case 'leave-team': {
      if(!data.associations.some(a=>a.teamId===command.teamId&&a.projectId===projectId&&a.status==='active'))throw Error('Team not associated with this project.');
      const member=data.teamMembers.find(m=>m.teamId===command.teamId&&m.principalId===actor&&m.status==='active');
      if(!member||member.role==='owner')throw Error('Transfer team ownership and accept it before leaving.');
      member.status='removed';touch(member);break;
    }
    case 'rename-team': { requireTeam(); const team = data.teams.find(team => team.id === command.teamId); team.displayName = cleanName(command.displayName, 'Team name'); touch(team); break; }
    case 'add-project-member': { requireManager(role); allowedRole(role, command.role); add(data.projectMembers, 'projectId', projectId, role, newPerson()); break; }
    case 'change-project-member': { change(data.projectMembers, 'projectId', projectId, role); break; }
    case 'add-team-member': { const access = requireTeam(); allowedRole(access, command.role); add(data.teamMembers, 'teamId', command.teamId, access, newPerson()); break; }
    case 'change-team-member': { change(data.teamMembers, 'teamId', command.teamId, requireTeam()); break; }
    case 'create-context': {
      requireManager(role);
      const context = { ...base(), projectId, name: cleanName(command.name, 'Context name'), purpose: cleanName(command.purpose, 'Purpose', 1000, false) }; data.contexts.push(context);
      data.contextMembers.push({ ...base(), contextId: context.id, principalId: actor, role: 'owner' }); break;
    }
    case 'edit-context': { requireContext(); const context = data.contexts.find(context => context.id === command.contextId); context.name = cleanName(command.name, 'Context name'); context.purpose = cleanName(command.purpose, 'Purpose', 1000, false); touch(context); break; }
    case 'add-context-member': {
      const access = requireContext();
      const target = projectRole(data, projectId, command.principalId);
      if (!target) throw new Error('Add this person to the project before granting context access.');
      if (isManager(command.role) && !isManager(target)) throw new Error('Context owners/admins also need project owner/admin permission.');
      add(data.contextMembers, 'contextId', command.contextId, access, command.principalId); break;
    }
    case 'change-context-member': {
      const access = requireContext();
      if (!command.remove && isManager(command.role) && !isManager(projectRole(data, projectId, command.principalId))) throw new Error('Context owners/admins also need project owner/admin permission.');
      change(data.contextMembers, 'contextId', command.contextId, access); break;
    }
  }
}
