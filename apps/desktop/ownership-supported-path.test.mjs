// Focused supported identity repair and successor authority acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createProjectRegistry} from './project-registry.mjs';
import {createCollaborationStore} from './collaboration-store.mjs';
import {createSecureContentStore} from './secure-content-store.mjs';
import {createTestingLabStore} from './testing-lab-store.mjs';
import {createTestCredentials} from './test-credentials.mjs';
import {readCertificate} from './remote-identity.mjs';
import {findProjectContext} from './context-finder.mjs';
import {PROJECT_TYPES} from '../../packages/core/projects.mjs';
import {dnaCandidates} from '../../packages/core/project-dna.mjs';
import {persistedProjectRoute,restoredProjectRoute} from '../web/src/navigation.mjs';
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'echodrop-lifecycle-'));
 t.after(async()=>{assert.equal(path.dirname(root),os.tmpdir());assert(path.basename(root).startsWith('echodrop-lifecycle-'));await fs.rm(root,{recursive:true,force:true});});
 const sealed=new Map(),protection={seal(value){const id=randomUUID();sealed.set(id,value);return id;},open(id){if(!sealed.has(id))throw Error('Missing protected value');return sealed.get(id);}};
 const registry=createProjectRegistry(path.join(root,'projects.json')),projects=[];
 for(const type of PROJECT_TYPES)projects.push(await registry.create({name:type,description:'',type,origin:'new'}));
 const store=createCollaborationStore(path.join(root,'members.json'),()=>registry.list(),undefined,protection);
 for(const p of projects)await store.snapshot(p.id);
 const content=createSecureContentStore(path.join(root,'content'),store),lab=createTestingLabStore(path.join(root,'lab.json'),store,{protection});
 return {root,registry,projects,store,protection,content,lab};
}
async function peer(f,projectId){
 const own=await createTestCredentials('host'),other=await createTestCredentials('peer');await f.store.remoteLocal(projectId,'import-identity',own);
 await f.store.remoteLocal(projectId,'create-invitee',{displayName:'Verified successor'});
 const principalId=(await f.store.snapshot(projectId)).directory.find(p=>p.kind==='record').id,fingerprint=readCertificate(other.certificate).fingerprint;
 await f.store.remoteLocal(projectId,'trust-peer',{principalId,certificate:other.certificate,fingerprint});return {principalId,fingerprint};
}
async function offer(f,projectId,who,extra={}){
 const snapshot=await f.store.execute(projectId,{action:'prepare-invitation-draft',recipientId:who.principalId,role:'member',expiresAt:new Date(Date.now()+3600000).toISOString(),...extra});
 const draft=snapshot.invitationDrafts.find(i=>i.status==='prepared'&&i.teamId===extra.teamId&&i.contextId===extra.contextId);
 await f.store.remoteLocal(projectId,'offer',{invitationId:draft.id});return draft;
}

test('original TLS key repair persists identity and revocations; replacement and lost OS identity fail closed',async t=>{
 const f=await fixture(t),p=f.projects[0].id,own=await createTestCredentials('repair-host');
 await f.store.remoteLocal(p,'import-identity',own);
 const whoCert=await createTestCredentials('revoked-peer');await f.store.remoteLocal(p,'create-invitee',{displayName:'Revoked'});
 const who=(await f.store.snapshot(p)).directory.find(x=>x.kind==='record'),fingerprint=readCertificate(whoCert.certificate).fingerprint;
 await f.store.remoteLocal(p,'trust-peer',{principalId:who.id,certificate:whoCert.certificate,fingerprint});
 await f.store.remoteLocal(p,'revoke-peer',{fingerprint});
 const file=path.join(f.root,'members.json'),before=JSON.parse(await fs.readFile(file,'utf8'));
 before.remoteIdentity.sealedKey='unavailable-protected-key';await fs.writeFile(file,JSON.stringify(before));
 await assert.rejects(f.store.remoteCredentials());
 await assert.rejects(f.store.remoteLocal(p,'repair-identity',whoCert));
 assert.equal(JSON.parse(await fs.readFile(file,'utf8')).remoteIdentity.sealedKey,'unavailable-protected-key');
 await f.store.remoteLocal(p,'repair-identity',own);
 const restarted=createCollaborationStore(file,()=>f.registry.list(),undefined,f.protection);
 assert.equal((await restarted.remoteCredentials()).fingerprint,readCertificate(own.certificate).fingerprint);
 assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')).projectMembers,before.projectMembers);
 await assert.rejects(restarted.remotePeer(fingerprint));
 const wrongOS=createCollaborationStore(file,()=>f.registry.list(),undefined,{seal(){throw Error('No OS key');},open(){throw Error('No OS key');}});
 await assert.rejects(wrongOS.remoteLocal(p,'repair-identity',own),/local participant identity/);
});

test('accepted team successor exercises real administration after restart; departed and revoked actors cannot administer',async t=>{
 const f=await fixture(t),p=f.projects[0].id,who=await peer(f,p),access=await offer(f,p,who);
 await f.store.remoteRequest(who.fingerprint,{version:1,action:'accept',invitationId:access.id});
 const team=(await f.store.execute(p,{action:'create-team',displayName:'Original'})).teams[0];
 const handover=await offer(f,p,who,{teamId:team.id,role:'owner',handover:true});
 const manage=(store,command)=>store.remoteRequest(who.fingerprint,{version:1,action:'manage-team',invitationId:handover.id,command});
 await assert.rejects(manage(f.store,{action:'rename-team',teamId:team.id,displayName:'Too early'}));
 await f.store.remoteRequest(who.fingerprint,{version:1,action:'accept',invitationId:handover.id});
 await assert.rejects(f.store.execute(p,{action:'rename-team',teamId:team.id,displayName:'Former owner'}));
 await f.store.execute(p,{action:'leave-team',teamId:team.id});
 const restarted=createCollaborationStore(path.join(f.root,'members.json'),()=>f.registry.list(),undefined,f.protection);
 const reply=await manage(restarted,{action:'rename-team',teamId:team.id,displayName:'Successor administered'});assert.equal(reply.teamName,'Successor administered');
 await assert.rejects(manage(restarted,{action:'rename-team',teamId:randomUUID(),displayName:'Wrong scope'}));
 await assert.rejects(manage(restarted,{action:'change-project-member',principalId:who.principalId,role:'owner'}));
 await assert.rejects(manage(restarted,{action:'change-team-member',teamId:team.id,principalId:who.principalId,remove:true}));
 await f.store.remoteLocal(p,'revoke-peer',{fingerprint:who.fingerprint});
 await assert.rejects(manage(restarted,{action:'rename-team',teamId:team.id,displayName:'Stale session'}));
 assert.equal((await restarted.snapshot(p)).role,'owner'); // Project ownership was never migrated.
});

test('interrupted team acceptance is atomic and retryable without abandoning the current owner',async t=>{
 const f=await fixture(t),p=f.projects[0].id,who=await peer(f,p),access=await offer(f,p,who);
 await f.store.remoteRequest(who.fingerprint,{version:1,action:'accept',invitationId:access.id});
 const team=(await f.store.execute(p,{action:'create-team',displayName:'Atomic'})).teams[0];
 const handover=await offer(f,p,who,{teamId:team.id,role:'owner',handover:true}),file=path.join(f.root,'members.json');
 const before=await fs.readFile(file,'utf8');
 const failed=createCollaborationStore(file,()=>f.registry.list(),{...fs,rename:async()=>{throw Error('Interrupted durable write');}},f.protection);
 await assert.rejects(failed.remoteRequest(who.fingerprint,{version:1,action:'accept',invitationId:handover.id}),/Interrupted durable write/);
 assert.equal(await fs.readFile(file,'utf8'),before);assert.equal((await f.store.snapshot(p)).teams[0].role,'owner');
 const restarted=createCollaborationStore(file,()=>f.registry.list(),undefined,f.protection);
 await restarted.remoteRequest(who.fingerprint,{version:1,action:'accept',invitationId:handover.id});
 await restarted.remoteRequest(who.fingerprint,{version:1,action:'accept',invitationId:handover.id});
 assert.equal((await restarted.snapshot(p)).teams[0].role,'member');
});

test('real loopback mutual TLS delivers successor acceptance and administration and denies revoked certificate',async t=>{
 const {createRemoteTransport}=await import('./remote-transport.mjs');
 const {validateRemoteReply}=await import('./remote-reply.mjs');
 const host=await fixture(t),client=await fixture(t),p=host.projects[0].id,cp=client.projects[0].id;
 const hostKey=await createTestCredentials('tls-owner'),clientKey=await createTestCredentials('tls-successor');
 const hostPin=readCertificate(hostKey.certificate).fingerprint,clientPin=readCertificate(clientKey.certificate).fingerprint;
 await host.store.remoteLocal(p,'import-identity',hostKey);await client.store.remoteLocal(cp,'import-identity',clientKey);
 await host.store.remoteLocal(p,'create-invitee',{displayName:'Successor'});await client.store.remoteLocal(cp,'create-invitee',{displayName:'Host'});
 const principalId=(await host.store.snapshot(p)).directory.find(x=>x.kind==='record').id;
 const hostRecord=(await client.store.snapshot(cp)).directory.find(x=>x.kind==='record').id;
 await host.store.remoteLocal(p,'trust-peer',{principalId,certificate:clientKey.certificate,fingerprint:clientPin});
 await client.store.remoteLocal(cp,'trust-peer',{principalId:hostRecord,certificate:hostKey.certificate,fingerprint:hostPin});
 const server=createRemoteTransport(host.store),caller=createRemoteTransport(client.store);t.after(async()=>{await server.stop();await caller.stop();});
 const {port}=await server.start();const query=request=>caller.query(hostPin,'127.0.0.1',port,{version:1,...request});
 const access=await offer(host,p,{principalId});await query({action:'accept',invitationId:access.id});
 const team=(await host.store.execute(p,{action:'create-team',displayName:'TLS team'})).teams[0];
 const handover=await offer(host,p,{principalId},{teamId:team.id,role:'owner',handover:true});
 await query({action:'accept',invitationId:handover.id});
 await host.store.execute(p,{action:'leave-team',teamId:team.id});
 const reply=validateRemoteReply(await query({action:'manage-team',invitationId:handover.id,command:{action:'rename-team',teamId:team.id,displayName:'TLS successor team'}}));
 assert.equal(reply.teamName,'TLS successor team');
 const roster=validateRemoteReply(await query({action:'manage-team',invitationId:handover.id,command:{action:'inspect-team',teamId:team.id}}));assert.equal(roster.teamMembers.length,1);assert.equal(roster.teamMembers[0].principalId,principalId);assert.equal(roster.teamMembers[0].role,'owner');
 await assert.rejects(query({action:'manage-team',invitationId:handover.id,command:{action:'inspect-team',teamId:randomUUID()}}));
 await assert.rejects(query({action:'manage-team',invitationId:handover.id,command:{action:'change-project-member',principalId,role:'owner'}}));
 await host.store.remoteLocal(p,'revoke-peer',{fingerprint:clientPin});
 await assert.rejects(query({action:'manage-team',invitationId:handover.id,command:{action:'rename-team',teamId:team.id,displayName:'Revoked'}}));
});
