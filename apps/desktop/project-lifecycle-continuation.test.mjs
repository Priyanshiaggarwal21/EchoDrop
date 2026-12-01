// Added for the lifecycle continuation; intentionally not executed during the no-repeat-test request.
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
test('seven project types, stale editing, archive isolation, restart and restored DNA lifecycle',async t=>{
 const f=await fixture(t),p=f.projects[0],other=f.projects[1];assert.equal(f.projects.length,7);
 const edited=await f.registry.update(p.id,{name:'Renamed'},p.updatedAt);await assert.rejects(f.registry.update(p.id,{name:'Stale'},p.updatedAt));
 const archived=await f.store.withProjectAdministration(p.id,()=>f.registry.lifecycle(p.id,'archive',edited.updatedAt));
 await assert.rejects(f.content.handle(null,{version:1,projectId:p.id,action:'content-info'}));await assert.rejects(f.lab.handle(null,{version:1,projectId:p.id,action:'testing-read'}));await assert.rejects(f.store.snapshot(p.id));
 assert(await f.content.handle(null,{version:1,projectId:other.id,action:'content-info'}));
 const disk=createProjectRegistry(path.join(f.root,'projects.json'));assert((await disk.list()).projects.find(x=>x.id===p.id).archivedAt);
 const restored=await f.store.withProjectAdministration(p.id,()=>disk.lifecycle(p.id,'restore',archived.updatedAt));assert(!restored.archivedAt);
 assert(dnaCandidates({project:restored}).events.some(e=>e.facts.action==='restored'));assert(dnaCandidates({project:restored}).events.some(e=>e.facts.action==='archived'));
 assert(await f.store.snapshot(p.id));
});
test('shared team invitations, explicit accepted ownership transfer and safe local team departure',async t=>{
 const f=await fixture(t),a=f.projects[0].id,b=f.projects[1].id,who=await peer(f,a);
 const projectInvite=await offer(f,a,who);await f.store.remoteRequest(who.fingerprint,{version:1,action:'accept',invitationId:projectInvite.id});
 const first=await f.store.execute(a,{action:'create-team',displayName:'Team one'}),teamId=first.teams[0].id;
 await f.store.execute(a,{action:'create-team',displayName:'Team two'});await f.store.execute(b,{action:'associate-team',teamId});
 const teamInvite=await offer(f,a,who,{teamId});await f.store.remoteRequest(who.fingerprint,{version:1,action:'accept',invitationId:teamInvite.id});
 await assert.rejects(f.store.withContentAuthority(who.fingerprint,b,undefined,x=>x));
 const handover=await offer(f,a,who,{teamId,role:'owner',handover:true});await f.store.remoteRequest(who.fingerprint,{version:1,action:'accept',invitationId:handover.id});
 assert.equal((await f.store.snapshot(a)).teams.find(x=>x.id===teamId).role,'member');
 await f.store.execute(a,{action:'leave-team',teamId});const data=JSON.parse(await fs.readFile(path.join(f.root,'members.json'),'utf8'));
 assert(data.teamMembers.some(m=>m.teamId===teamId&&m.principalId===who.principalId&&m.role==='owner'&&m.status==='active'));
 assert(data.teamMembers.some(m=>m.teamId===teamId&&m.principalId===data.localPrincipalId&&m.status==='removed'));
 await assert.rejects(f.store.remoteRequest(who.fingerprint,{version:1,action:'leave-team',invitationId:handover.id}));
});
test('purpose-bound guest access expires after acceptance and cannot escalate to another project',async t=>{
 const f=await fixture(t),p=f.projects[0].id,who=await peer(f,p),at=Date.now();const draft=await offer(f,p,who,{role:'guest',purpose:'Review shared design',accessExpiresAt:new Date(at+60000).toISOString()});
 await f.store.remoteRequest(who.fingerprint,{version:1,action:'accept',invitationId:draft.id});assert.equal((await f.store.withContentAuthority(who.fingerprint,p,undefined,x=>x)).canWrite,false);
 t.mock.method(Date,'now',()=>at+60001);await assert.rejects(f.store.withContentAuthority(who.fingerprint,p,undefined,x=>x));
});
test('Context Finder rechecks archive/authority changes and persistent navigation carries only scope',async t=>{
 const f=await fixture(t),p=f.projects[0];const result=await findProjectContext(f.store,p.id,undefined,'build',{testing:async()=>({items:[{id:randomUUID(),title:'Build result',summary:'Verified source projection'}]})});assert.equal(result.results.length,1);
 await assert.rejects(findProjectContext(f.store,p.id,undefined,'build',{testing:async()=>{await f.registry.lifecycle(p.id,'archive',p.updatedAt);return {items:[]};}}));
 const route=persistedProjectRoute({screen:'Settings',activeProjectId:p.id,activeContextId:randomUUID(),mode:'files'});assert.equal(restoredProjectRoute(JSON.stringify(route)).projectId,p.id);assert.equal(restoredProjectRoute('{broken'),null);
});
test('Context Finder matches titles, snippets and IDs in scope while hiding failed-source content',async()=>{
 const projectId=randomUUID(),contextId=randomUUID(),principalId=randomUUID(),titleId=randomUUID(),snippetId=randomUUID(),idMatch='checkout-record';
 const collaboration={withGuardianAuthority:async(_fp,p,c,fn)=>{if(p!==projectId||c!==contextId)throw Error('denied');return fn({principalId,authorityRevision:'a'.repeat(64),projectRevision:'b'.repeat(64),identityBinding:'c'.repeat(64)});}};
 const result=await findProjectContext(collaboration,projectId,contextId,'CHECKOUT',{
  files:async()=>({items:[{id:titleId,title:'Checkout plan '+ 'x'.repeat(250),summary:'safe result'},{id:randomUUID(),title:'UNMATCHED_PRIVATE_MARKER',summary:'unrelated'}]}),
  history:async()=>({items:[{id:snippetId,title:'Build history',summary:'checkout '+ 'y'.repeat(1100)}],more:true}),
  testing:async()=>({items:[{id:idMatch,title:'Test record',summary:'safe result'},{id:randomUUID(),title:'Unrelated',summary:'No match'}]}),
  handoffs:async()=>{throw Error('CONFIDENTIAL_UNAUTHORIZED_TITLE');}
 });
 assert.deepEqual(result.results.map(r=>r.id),[titleId,snippetId,idMatch]);assert.equal(result.results[0].title.length,240);assert.equal(result.results[1].summary.length,1000);
 assert.equal(result.partial,true);assert.deepEqual(result.unavailable,['handoffs']);assert.doesNotMatch(JSON.stringify(result),/CONFIDENTIAL_UNAUTHORIZED_TITLE|UNMATCHED_PRIVATE_MARKER/);
 let collected=false;await assert.rejects(findProjectContext(collaboration,randomUUID(),contextId,'checkout',{files:async()=>{collected=true;return{items:[]};}}),/denied/);assert.equal(collected,false);
});

test('ordinary peer can leave project access without erasing data or acquiring another scope',async t=>{
 const f=await fixture(t),p=f.projects[0].id,who=await peer(f,p),draft=await offer(f,p,who);await f.store.remoteRequest(who.fingerprint,{version:1,action:'accept',invitationId:draft.id});
 const reply=await f.store.remoteRequest(who.fingerprint,{version:1,action:'leave-project',invitationId:draft.id});assert.equal(reply.status,'revoked');await assert.rejects(f.store.withContentAuthority(who.fingerprint,p,undefined,a=>a));assert(await f.store.snapshot(p));
});
