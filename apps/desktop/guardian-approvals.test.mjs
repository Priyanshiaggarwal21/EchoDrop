import {createTestCredentials} from './test-credentials.mjs';
const testCredentials=Object.fromEntries(await Promise.all(['host','peer','attacker'].map(async name=>[name,await createTestCredentials('EchoDrop TEST ONLY '+name)])));
import {assessExecutionReadiness} from './guardian-readiness.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createCollaborationStore} from './collaboration-store.mjs';
import {createGuardianStore} from './guardian-store.mjs';
import {createRemoteTransport} from './remote-transport.mjs';
import {readCertificate} from './remote-identity.mjs';
import {PROPOSED_ACTIONS,validateGuardianReply} from '../../packages/core/guardian.mjs';
import {createDnaStore} from './project-dna-store.mjs';
import {derivePulse} from '../../packages/core/pulse.mjs';
const first=r=>r.records[0],latest=p=>p.authorizations.at(-1);
async function fixture(t,departure=false){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'echodrop-consent-'));t.after(async()=>{assert.equal(path.dirname(root),os.tmpdir());assert(path.basename(root).startsWith('echodrop-consent-'));await fs.rm(root,{recursive:true,force:true});});
 let failWrite=false,interruptReply=false;const io={...fs,rename:async(...args)=>{if(failWrite){failWrite=false;throw Error('Simulated atomic write failure');}return fs.rename(...args);}};let clock=Date.now();const seals=new Map(),protection={seal(s){const id=randomUUID();seals.set(id,s);return id;},open(id){if(!seals.has(id))throw Error('bad seal');return seals.get(id);}},projectId=randomUUID(),otherId=randomUUID(),store=createCollaborationStore(path.join(root,'host.json'),async()=>({projects:[{id:projectId,name:'Project'},{id:otherId,name:'Other'}]}),io,protection);
 const owner=(await store.snapshot(projectId)).actor.id;await store.snapshot(otherId);const departing=(await store.execute(projectId,{action:'add-project-member',displayName:'PRIVATE PERSON',role:'member'})).members.find(m=>m.role==='member').principalId;
 const peers={};for(const name of ['host','peer','attacker']){const {certificate,key}=testCredentials[name];const id=name==='host'?projectId:randomUUID(),s=name==='host'?store:createCollaborationStore(path.join(root,name+'.json'),async()=>({projects:[{id,name}]}),undefined,protection);await s.snapshot(id);await s.remoteLocal(id,'import-identity',{certificate,key});peers[name]={store:s,id,certificate,fingerprint:readCertificate(certificate).fingerprint};}
 const host=peers.host,clients=[];async function trust(a,b){await a.store.remoteLocal(a.id,'create-invitee',{displayName:'Participant'});const id=(await a.store.snapshot(a.id)).directory.filter(p=>p.kind==='record').at(-1).id;await a.store.remoteLocal(a.id,'trust-peer',{certificate:b.certificate,fingerprint:b.fingerprint,principalId:id});return id;}
 for(const name of ['peer','attacker']){const peer=peers[name];peer.principalId=await trust(host,peer);await trust(peer,host);const draft=(await store.execute(projectId,{action:'prepare-invitation-draft',recipientId:peer.principalId,role:'member',expiresAt:null})).invitationDrafts.at(-1);await store.remoteLocal(projectId,'offer',{invitationId:draft.id});await store.remoteRequest(peer.fingerprint,{version:1,action:'accept',invitationId:draft.id});}
 await store.execute(projectId,{action:'change-project-member',principalId:peers.attacker.principalId,role:'admin'});
 let departureServices,withDepartureEvidence;
 if(departure){
  const {createIntentionStore}=await import('./intention-store.mjs'),{createTestingLabStore}=await import('./testing-lab-store.mjs'),{createSecureContentStore}=await import('./secure-content-store.mjs'),{createDeliveryQueue}=await import('./delivery-queue.mjs'),{departureCoordinator}=await import('./guardian-departure.mjs');
  const intentions=createIntentionStore(path.join(root,'departure-intentions.json'),store),testing=createTestingLabStore(path.join(root,'departure-testing.json'),store,{protection}),content=createSecureContentStore(path.join(root,'departure-content'),store),queue=createDeliveryQueue(path.join(root,'departure-queue'),{protection,authorize:id=>store.snapshot(id),execute:(_project,_target,q)=>content.handle(null,q)});
  departureServices={intentions,testing,content,queue};withDepartureEvidence=departureCoordinator({collaboration:store,...departureServices});
 }
 const sources={transfers:[],queue:[],queueKnown:true};let hidden=false;const file=path.join(root,'guardian.json'),make=()=>createGuardianStore(file,store,{protection,withDepartureEvidence,now:()=>clock,afterDepartureCommit:async()=>{if(interruptReply){interruptReply=false;throw Error('Simulated interrupted departure reply');}},afterAdministrativeCommit:async()=>{if(interruptReply){interruptReply=false;throw Error('Simulated interrupted reply');}},collect:async fp=>{if(departureServices){sources.responsibilities=await departureServices.testing.responsibilities(null,{projectId});const work=await departureServices.intentions.responsibilities(null,{projectId});sources.responsibilities.items.push(...work.items);sources.queue=await departureServices.queue.continuity(projectId);}
 return {...sources,transfers:hidden&&fp===peers.peer.fingerprint?[]:sources.transfers,queue:fp===null?sources.queue:[],queueKnown:fp===null,bindingSources:sources};}});let guardian=make();
 const server=createRemoteTransport(store,undefined,undefined,undefined,undefined,undefined,undefined,undefined,(fp,q)=>guardian.handle(fp,q));const {port}=await server.start();t.after(async()=>{await server.stop();for(const c of clients)await c.stop();});
 for(const name of ['peer','attacker']){const c=createRemoteTransport(peers[name].store);clients.push(c);peers[name].query=q=>c.query(host.fingerprint,'127.0.0.1',port,{version:1,projectId,action:'guardian-list',...q});}
 const call=(action,operation,scope={})=>guardian.handle(null,{version:1,projectId,action:'guardian-'+action,...(operation?{operation}:{}),...scope});
 async function prepare(extra={},scope={}){const planId=randomUUID(),pick=r=>r.records.find(p=>p.id===planId);let p=pick(await call('create',{id:randomUUID(),planId,baseVersion:0,departingId:departing,successorId:peers.peer.principalId,proposal:'remove-membership',actions:[...PROPOSED_ACTIONS],...extra},scope));p=pick(await call('review',{id:randomUUID(),planId:p.id,baseVersion:p.version},scope));return pick(await call('request-approval',{id:randomUUID(),planId:p.id,baseVersion:p.version,expiresInMinutes:5},scope));}
 const decision=(p,kind)=>({action:'guardian-'+kind,operation:{id:randomUUID(),planId:p.id,baseVersion:p.version,authorizationId:latest(p).id,authorizationVersion:latest(p).version,digest:latest(p).digest}});
 return{departureServices,failWrite:()=>{failWrite=true;},interruptReply:()=>{interruptReply=true;},root,file,protection,projectId,otherId,owner,departing,store,peers,sources,call,prepare,decision,guardian:()=>guardian,restart:()=>{guardian=make();},advance:ms=>clock+=ms,hide:()=>{hidden=true;}};
}
test('three distinct authenticated principals approve and accept exact revision over real TLS; execution stays blocked',async t=>{const f=await fixture(t),p=await f.prepare(),before=await fs.readFile(path.join(f.root,'host.json'),'utf8');assert.equal(latest(p).status,'pending');const approved=first(await f.peers.attacker.query(f.decision(p,'approve')));assert.equal(latest(approved).status,'pending');const view=await f.peers.peer.query({});assert.equal(view.canPlan,false);assert.deepEqual(view.members.map(m=>m.id),[f.peers.peer.principalId]);const accepted=await f.peers.peer.query(f.decision(approved,'accept')),a=latest(first(accepted));assert.equal(a.status,'consent-complete');assert.deepEqual(a.decisions.map(d=>d.actorId),[f.peers.attacker.principalId,f.peers.peer.principalId]);assert.equal(accepted.readiness[0].ready,false);assert(accepted.readiness[0].blockers.includes('verified-recovery-required'));assert(accepted.readiness[0].blockers.some(b=>b.startsWith('unknown:')));assert.equal(await fs.readFile(path.join(f.root,'host.json'),'utf8'),before);});
test('requester cannot approve itself, wrong principal cannot accept and actor IDs cannot be supplied',async t=>{const f=await fixture(t),p=await f.prepare();await assert.rejects(f.call('approve',f.decision(p,'approve').operation),/independent/);await assert.rejects(f.peers.attacker.query(f.decision(p,'accept')));await assert.rejects(f.peers.peer.query({...f.decision(p,'accept'),operation:{...f.decision(p,'accept').operation,actorId:f.peers.attacker.principalId}}));await assert.rejects(f.peers.peer.query(f.decision(p,'approve')));});
test('replay, second approval and forged immutable digest are rejected',async t=>{const f=await fixture(t),p=await f.prepare(),q=f.decision(p,'approve');const approved=first(await f.peers.attacker.query(q));await assert.rejects(f.peers.attacker.query(q));await assert.rejects(f.peers.attacker.query(f.decision(approved,'approve')));const bad=f.decision(approved,'accept');bad.operation.digest='a'.repeat(64);await assert.rejects(f.peers.peer.query(bad));});
test('successor decline and independent rejection are durable terminal decisions',async t=>{const f=await fixture(t);let p=await f.prepare();p=first(await f.peers.peer.query(f.decision(p,'decline')));assert.equal(latest(p).status,'declined');await assert.rejects(f.peers.attacker.query(f.decision(p,'approve')));p=await f.prepare();const rejectedId=p.id;p=(await f.peers.attacker.query(f.decision(p,'reject'))).records.find(r=>r.id===rejectedId);assert.equal(latest(p).status,'rejected');f.restart();assert.equal(latest((await f.call('list')).records.find(r=>r.id===rejectedId)).status,'rejected');});
test('expiry survives restart and prevents acceptance even after approval',async t=>{const f=await fixture(t);let p=await f.prepare();p=first(await f.peers.attacker.query(f.decision(p,'approve')));f.advance(300001);await assert.rejects(f.peers.peer.query(f.decision(p,'accept')));f.restart();assert.equal(latest(first(await f.call('list'))).status,'expired');});
test('membership change and peer revocation invalidate recorded consent',async t=>{const f=await fixture(t);let p=await f.prepare();p=first(await f.peers.attacker.query(f.decision(p,'approve')));p=first(await f.peers.peer.query(f.decision(p,'accept')));await f.store.remoteLocal(f.projectId,'revoke-peer',{fingerprint:f.peers.attacker.fingerprint});const r=first(await f.call('list'));assert.equal(r.status,'stale');assert.equal(latest(r).status,'stale');await assert.rejects(f.peers.attacker.query({}));});
test('plan updates bind a new revision and never carry old decisions forward',async t=>{const f=await fixture(t),p=await f.prepare();const updated=first(await f.call('update',{id:randomUUID(),planId:p.id,baseVersion:p.version,departingId:f.departing,successorId:f.peers.peer.principalId,proposal:'step-down',actions:[...PROPOSED_ACTIONS]}));assert.equal(latest(updated).status,'stale');assert.equal(latest(updated).snapshot.proposal,'remove-membership');await assert.rejects(f.peers.peer.query(f.decision(p,'accept')));});
test('dependency changes and lost source visibility invalidate authorization without disclosing hidden evidence',async t=>{const f=await fixture(t);f.sources.transfers=[{id:randomUUID(),senderId:f.departing,recipientId:f.peers.peer.principalId,state:'completed',delivery:'Delivered',name:'SECRET'}];let p=await f.prepare();p=first(await f.peers.attacker.query(f.decision(p,'approve')));f.hide();const hidden=await f.peers.peer.query({});assert.equal(hidden.records.length,0);assert.equal(latest(first(await f.call('list'))).status,'stale');assert(!JSON.stringify(hidden).includes('SECRET'));});
test('cross-project and cross-context decisions are denied',async t=>{const f=await fixture(t),p=await f.prepare();await assert.rejects(f.call('accept',f.decision(p,'accept').operation,{projectId:f.otherId}));await assert.rejects(f.peers.peer.query({...f.decision(p,'accept'),contextId:randomUUID()}));await assert.rejects(f.peers.attacker.query({...f.decision(p,'approve'),projectId:f.otherId}));});
test('corrupt consent data fails closed without rewriting protected history',async t=>{const f=await fixture(t);await f.prepare();const envelope=JSON.parse(await fs.readFile(f.file,'utf8')),d=JSON.parse(f.protection.open(envelope.sealed));d.plans[0].authorizations[0].snapshot.actions=['execute-removal'];const corrupt=JSON.stringify({version:1,sealed:f.protection.seal(JSON.stringify(d))});await fs.writeFile(f.file,corrupt);await assert.rejects(f.call('list'),/corrupt/);assert.equal(await fs.readFile(f.file,'utf8'),corrupt);});
test('restart retains immutable consent, redacted DNA/Pulse history and fail-closed readiness',async t=>{const f=await fixture(t);let p=await f.prepare();p=first(await f.peers.attacker.query(f.decision(p,'approve')));p=first(await f.peers.peer.query(f.decision(p,'accept')));f.restart();assert.deepEqual(latest(first(await f.call('list'))),latest(p));const dna=createDnaStore(path.join(f.root,'dna.json'),f.store,{protection:f.protection,collect:async()=>({guardian:await f.guardian().observations(null,{projectId:f.projectId})})}),events=await dna.handle(null,{version:1,action:'dna-read',projectId:f.projectId,since:0});for(const action of ['approval-requested','administrator-approved','successor-accepted'])assert(events.events.some(e=>e.facts.action===action));assert(!/PRIVATE|SECRET|identityBinding|requesterBinding/.test(JSON.stringify(events)));const pulse=derivePulse({guardian:[p]});assert(pulse[0].evidence.includes('consent-complete'));assert(!pulse[0].evidence.includes('identityBinding'));});
test('IPC exposes explicit consent actions and validates peer scope; UI requires review confirmation',async t=>{const f=await fixture(t);let handler;const {installSecureContent}=await import('./secure-content-ipc.cjs');installSecureContent({ipcMain:{handle(_k,h){handler=h;}},trusted:e=>{if(!e.trusted)throw Error('untrusted');},getStore:async()=>f.store,guardianStore:async()=>f.guardian()});await f.prepare();const target={mode:'local',projectId:f.projectId};const reply=await handler({trusted:true},f.projectId,'guardian-list',{target});validateGuardianReply(reply,target);await assert.rejects(handler({},f.projectId,'guardian-approve',{target}),/untrusted/);const ui=await fs.readFile(new URL('../web/src/HandoverConsent.tsx',import.meta.url),'utf8');for(const text of ['request-approval','Approve this revision','Accept as intended successor','Reject this revision','Decline handover','!confirmed'])assert(ui.includes(text));});

test('authorized context successor can accept only the matching context revision',async t=>{const f=await fixture(t),contextId=(await f.store.execute(f.projectId,{action:'create-context',name:'Handover',purpose:''})).contexts[0].id;await f.store.execute(f.projectId,{action:'add-context-member',contextId,principalId:f.departing,role:'member'});await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.attacker.principalId,role:'member'});for(const name of ['peer','attacker']){const peer=f.peers[name],draft=(await f.store.execute(f.projectId,{action:'prepare-invitation-draft',contextId,recipientId:peer.principalId,role:'member',expiresAt:null})).invitationDrafts.at(-1);await f.store.remoteLocal(f.projectId,'offer',{invitationId:draft.id});await f.store.remoteRequest(peer.fingerprint,{version:1,action:'accept',invitationId:draft.id});}await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.attacker.principalId,role:'admin'});await f.store.execute(f.projectId,{action:'change-context-member',contextId,principalId:f.peers.attacker.principalId,role:'admin'});let p=await f.prepare({}, {contextId});await assert.rejects(f.peers.attacker.query(f.decision(p,'approve')));p=first(await f.peers.attacker.query({...f.decision(p,'approve'),contextId}));p=first(await f.peers.peer.query({...f.decision(p,'accept'),contextId}));assert.equal(latest(p).status,'consent-complete');assert.equal(latest(p).snapshot.contextId,contextId);});
test('new pending dependencies invalidate consent; cancellation never executes the proposal',async t=>{const f=await fixture(t);let p=await f.prepare();p=first(await f.peers.attacker.query(f.decision(p,'approve')));f.sources.queue.push({id:randomUUID(),senderId:f.owner,recipientId:f.departing,state:'Queued',cancelPending:false});p=first(await f.call('list'));assert.equal(latest(p).status,'stale');const result=first(await f.call('cancel',{id:randomUUID(),planId:p.id,baseVersion:p.version}));assert.equal(result.status,'cancelled');assert.equal((await f.store.snapshot(f.projectId)).members.find(m=>m.principalId===f.departing).status,'active');});
test('local-owner invariant remains an execution blocker and expiry is bounded',async t=>{const f=await fixture(t);let p=await f.prepare({departingId:f.owner});const r=await f.call('list');assert(r.readiness[0].blockers.includes('blocked:local-owner-invariant'));f.advance(300001);await f.call('list');await assert.rejects(f.call('request-approval',{id:randomUUID(),planId:p.id,baseVersion:p.version,expiresInMinutes:1441}),/expiry/);assert.equal((await f.store.snapshot(f.projectId)).role,'owner');});

test('readiness verifies fresh consent but reports recovery and other-device dependencies UNKNOWN over TLS',async t=>{const f=await fixture(t);let p=await f.prepare();p=first(await f.peers.attacker.query(f.decision(p,'approve')));const response=await f.peers.peer.query(f.decision(p,'accept')),r=response.readiness[0];assert.equal(r.status,'UNKNOWN');assert.equal(r.ready,false);assert.equal(r.executionAvailable,false);for(const code of ['consent-revision','consent-lifecycle','scope-authority','administrator-eligibility','successor-eligibility','successor-acceptance','identity-bindings'])assert.equal(r.checks.find(c=>c.code===code).status,'PASS',code);assert.equal(r.checks.find(c=>c.code==='recovery-capability').status,'UNKNOWN');assert(r.checks.some(c=>c.code==='risk:other-device-queues'&&c.status==='UNKNOWN'));validateGuardianReply(response,{projectId:f.projectId});assert(!/PRIVATE|identityBinding|fingerprint|SECRET/.test(JSON.stringify(r)));});
test('readiness detects revoked successors, stale revision, and lost current eligibility',async t=>{const f=await fixture(t);let p=await f.prepare();p=first(await f.peers.attacker.query(f.decision(p,'approve')));await f.peers.peer.query(f.decision(p,'accept'));await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.peer.principalId,remove:true});const r=(await f.call('list')).readiness[0];assert.equal(r.status,'BLOCKED');for(const code of ['consent-revision','consent-lifecycle','scope-authority','successor-eligibility','identity-bindings'])assert.equal(r.checks.find(c=>c.code===code).status,'BLOCKED',code);await assert.rejects(f.peers.peer.query({}));});
test('readiness references current pending transfers, incomplete saves and queues deterministically after restart',async t=>{const f=await fixture(t),id=randomUUID(),queueId=randomUUID();f.sources.transfers=[{id,senderId:f.departing,recipientId:f.peers.peer.principalId,state:'completed',delivery:'Delivered',name:'SECRET'}];f.sources.queue=[{id:queueId,senderId:f.owner,recipientId:f.departing,state:'Queued',cancelPending:false}];await f.prepare();const a=await f.call('list'),r=a.readiness[0];assert.equal(r.status,'BLOCKED');assert.deepEqual(r.checks.find(c=>c.code==='risk:pending-transfer').evidence,[{source:'transfer',id}]);assert.deepEqual(r.checks.find(c=>c.code==='risk:pending-queue').evidence,[{source:'queue',id:queueId}]);f.restart();assert.deepEqual((await f.call('list')).readiness,r?[r]:[]);assert(!JSON.stringify(r).includes('SECRET'));});
test('readiness rejects missing or cross-scope assessments and unsupported recovery claims at IPC validation',async t=>{const f=await fixture(t);await f.prepare();const r=await f.call('list');const missing=structuredClone(r);delete missing.readiness;assert.throws(()=>validateGuardianReply(missing,{projectId:f.projectId}),/missing/);const cross=structuredClone(r);cross.readiness[0].projectId=f.otherId;assert.throws(()=>validateGuardianReply(cross,{projectId:f.projectId}),/scoped/);const fake=structuredClone(r);fake.readiness[0].checks.find(c=>c.code==='recovery-capability').status='PASS';assert.throws(()=>validateGuardianReply(fake,{projectId:f.projectId}),/recovery/);const ui=await fs.readFile(new URL('../web/src/HandoverConsent.tsx',import.meta.url),'utf8');assert(ui.includes('readiness.checks'));assert(!ui.includes('handoverReadiness(plan)'));});
test('readiness independently detects changed recorded identity and exact action mismatch',async t=>{const f=await fixture(t);let p=await f.prepare();p=first(await f.peers.attacker.query(f.decision(p,'approve')));p=first(await f.peers.peer.query(f.decision(p,'accept')));const auth=await f.store.withGuardianAuthority(null,f.projectId,undefined,a=>a);auth.members.find(m=>m.id===f.peers.peer.principalId).currentIdentityBinding='0'.repeat(64);const identity=assessExecutionReadiness(p,auth,f.sources,p.guard,Date.parse(latest(p).updatedAt));assert.equal(identity.checks.find(c=>c.code==='identity-bindings').status,'BLOCKED');const changed=structuredClone(p);changed.actions=changed.actions.slice(1);const actions=assessExecutionReadiness(changed,auth,f.sources,p.guard,Date.parse(latest(p).updatedAt));assert.equal(actions.checks.find(c=>c.code==='consent-revision').status,'BLOCKED');});

test('recovery evidence is consent-bound; changed integrity and expiry durably invalidate acceptance',async t=>{
 const f=await fixture(t),at=Date.now()-10000;
 f.sources.recoveryEvidence=[{snapshotId:randomUUID(),projectId:f.projectId,principalId:f.owner,policy:'project-metadata-restore/v2',sourceVersion:'a'.repeat(64),createdAt:new Date(at-1000).toISOString(),verifiedAt:new Date(at).toISOString(),expiresAt:new Date(at+60000).toISOString(),status:'VERIFIED',proof:'independent-process-decryption',completeRecovery:false}];
 let p=await f.prepare();p=first(await f.peers.attacker.query(f.decision(p,'approve')));p=first(await f.peers.peer.query(f.decision(p,'accept')));
 assert.equal(latest(p).status,'consent-complete');const previous=p.guard;
 f.sources.recoveryEvidence[0].sourceVersion='b'.repeat(64);
 p=first(await f.call('list'));assert.equal(p.status,'stale');assert.equal(latest(p).status,'stale');assert.notEqual(p.observedGuard,previous);
 f.restart();assert.equal(latest(first(await f.call('list'))).status,'stale');
 const fresh=await f.prepare();f.advance(60001);const after=await f.call('list');assert.equal(latest(after.records.find(r=>r.id===fresh.id)).status,'stale');
 assert.equal(after.readiness.find(r=>r.planId===fresh.id).checks.find(c=>c.code==='recovery-metadata').status,'BLOCKED');
 assert.equal(after.readiness.find(r=>r.planId===fresh.id).executionAvailable,false);
});

async function administrativePlan(f){
 await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.departing,role:'admin'});
 await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.peer.principalId,role:'admin'});
 await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.attacker.principalId,role:'owner'});
 let p=await f.prepare({proposal:'administrative-step-down'});
 p=first(await f.peers.attacker.query(f.decision(p,'approve')));
 return first(await f.peers.peer.query(f.decision(p,'accept')));
}
test('administrative-only role reduction commits atomically with receipt, concurrent retries and restart projection',async t=>{
 const f=await fixture(t),p=await administrativePlan(f),operation={id:randomUUID(),planId:p.id,baseVersion:p.version};
 const replies=await Promise.all([f.call('admin-execute',operation),f.call('admin-execute',operation)]);
 const receipt=replies[0].records.find(r=>r.id===p.id).administrativeReceipt;
 assert.equal(receipt.toRole,'member');assert.equal(receipt.hostAuthorityTransferred,false);
 assert.deepEqual(replies[1].records.find(r=>r.id===p.id).administrativeReceipt,receipt);
 const snapshot=await f.store.snapshot(f.projectId);assert.equal(snapshot.members.find(m=>m.principalId===f.departing).role,'member');assert.equal(snapshot.members.find(m=>m.principalId===f.owner).role,'owner');
 f.restart();const retry=await f.call('admin-execute',operation);assert.deepEqual(retry.records.find(r=>r.id===p.id).administrativeReceipt,receipt);
 assert.equal((await f.store.administrativeHistory(null,f.projectId)).length,1);
 await assert.rejects(f.call('admin-execute',{...operation,id:randomUUID()}));await assert.rejects(f.call('admin-execute',operation,{projectId:f.otherId}));
 const {dnaCandidates}=await import('../../packages/core/project-dna.mjs');assert(dnaCandidates({guardian:retry.records}).events.some(e=>e.facts.action==='administrative-step-down'));
 assert(derivePulse({guardian:retry.records}).some(e=>e.evidence.includes('Host authority unchanged')));
 validateGuardianReply(retry,{projectId:f.projectId});
});
test('administrative execution rejects expired consent, revoked successor, cancellation, pending dependencies and non-owner',async t=>{
 for(const reason of ['expiry','revoke','cancel','dependency','actor']){
  const f=await fixture(t),p=await administrativePlan(f),operation={id:randomUUID(),planId:p.id,baseVersion:p.version};
  if(reason==='expiry')f.advance(300001);
  if(reason==='revoke')await f.store.remoteLocal(f.projectId,'revoke-peer',{fingerprint:f.peers.peer.fingerprint});
  if(reason==='cancel')await f.call('cancel',{id:randomUUID(),planId:p.id,baseVersion:p.version});
  if(reason==='dependency')f.sources.queue.push({id:randomUUID(),senderId:f.departing,recipientId:f.owner,state:'Queued',cancelPending:false});
  if(reason==='actor')await assert.rejects(f.peers.peer.query({action:'guardian-admin-execute',operation}));else await assert.rejects(f.call('admin-execute',operation));
  assert.equal((await f.store.snapshot(f.projectId)).members.find(m=>m.principalId===f.departing).role,'admin');assert.equal((await f.store.administrativeHistory(null,f.projectId)).length,0);
 }
});

test('administrative atomic write failure preserves both role and receipt; interrupted reply reconciles from membership receipt',async t=>{
 const f=await fixture(t),p=await administrativePlan(f),operation={id:randomUUID(),planId:p.id,baseVersion:p.version};
 f.failWrite();await assert.rejects(f.call('admin-execute',operation),/atomic write failure/);
 assert.equal((await f.store.snapshot(f.projectId)).members.find(m=>m.principalId===f.departing).role,'admin');assert.equal((await f.store.administrativeHistory(null,f.projectId)).length,0);
 f.interruptReply();await assert.rejects(f.call('admin-execute',operation),/interrupted reply/);f.restart();
 const reply=await f.call('admin-execute',operation),plan=reply.records.find(r=>r.id===p.id);assert.equal(plan.administrativeReceipt.id,operation.id);assert.equal((await f.store.administrativeHistory(null,f.projectId)).length,1);
 await assert.rejects(f.call('cancel',{id:randomUUID(),planId:p.id,baseVersion:plan.version}),/immutable/);
});

test('typed administrative action reaches authorized IPC; untrusted invocation cannot mutate',async t=>{
 const f=await fixture(t),p=await administrativePlan(f);let handler;const {installSecureContent}=await import('./secure-content-ipc.cjs');
 installSecureContent({ipcMain:{handle(_key,h){handler=h;}},trusted:e=>{if(!e.trusted)throw Error('Untrusted');},getStore:async()=>f.store,guardianStore:async()=>f.guardian()});
 const target={mode:'local',projectId:f.projectId},operation={id:randomUUID(),planId:p.id,baseVersion:p.version};
 await assert.rejects(handler({},f.projectId,'guardian-admin-execute',{target,operation}),/Untrusted/);
 const result=await handler({trusted:true},f.projectId,'guardian-admin-execute',{target,operation});assert.equal(result.records.find(r=>r.id===p.id).administrativeReceipt.id,operation.id);
});

test('host migration signed preparation verifies successor possession, persists, cancels and never changes authority pins',async t=>{
 const f=await fixture(t);await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.peer.principalId,role:'admin'});
 const id=randomUUID(),before=await f.store.remoteStatus(),stage=await f.store.hostMigration(null,f.projectId,'propose',{id,successorFingerprint:f.peers.peer.fingerprint}),offer=stage.records[0].offer;
 assert.equal(stage.authorityTransferred,false);assert.equal(stage.cutoverAvailable,false);assert(!JSON.stringify(stage).includes('PRIVATE KEY'));
 const proof=await f.peers.peer.store.hostMigration(null,f.peers.peer.id,'sign-acceptance',{offer});
 const prepared=await f.store.hostMigration(null,f.projectId,'accept',{id,proof});assert.equal(prepared.records[0].status,'prepared');
 await assert.rejects(f.store.hostMigration(null,f.projectId,'accept',{id,proof}),/replay/);
 const restarted=createCollaborationStore(path.join(f.root,'host.json'),async()=>({projects:[{id:f.projectId,name:'Project'},{id:f.otherId,name:'Other'}]}),undefined,f.protection);
 assert.equal((await restarted.hostMigration(null,f.projectId,'list',{})).records[0].status,'prepared');assert.deepEqual(await f.store.remoteStatus(),before);
 assert.equal((await restarted.hostMigration(null,f.projectId,'cancel',{id})).records[0].status,'cancelled');
 await assert.rejects(restarted.hostMigration(null,f.projectId,'accept',{id,proof}));await assert.rejects(restarted.hostMigration(null,f.projectId,'propose',{id,successorFingerprint:f.peers.peer.fingerprint}));
 const next=await restarted.hostMigration(null,f.projectId,'propose',{id:randomUUID(),successorFingerprint:f.peers.peer.fingerprint});assert.equal(next.records.at(-1).offer.statement.epoch,2);
});
test('host migration rejects forgery, wrong pins, cross-project acceptance, conflicting proposals and revoked successor',async t=>{
 const f=await fixture(t);await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.peer.principalId,role:'admin'});
 const id=randomUUID(),stage=await f.store.hostMigration(null,f.projectId,'propose',{id,successorFingerprint:f.peers.peer.fingerprint}),offer=stage.records[0].offer;
 const altered=structuredClone(offer);altered.statement.projectId=randomUUID();await assert.rejects(f.peers.peer.store.hostMigration(null,f.peers.peer.id,'sign-acceptance',{offer:altered}),/signature/);
 await assert.rejects(f.peers.attacker.store.hostMigration(null,f.peers.attacker.id,'sign-acceptance',{offer}),/successor/);
 await assert.rejects(f.store.hostMigration(null,f.projectId,'propose',{id:randomUUID(),successorFingerprint:f.peers.peer.fingerprint}),/active/);
 const proof=await f.peers.peer.store.hostMigration(null,f.peers.peer.id,'sign-acceptance',{offer});const forged=structuredClone(proof);forged.signature=Buffer.alloc(384).toString('base64');await assert.rejects(f.store.hostMigration(null,f.projectId,'accept',{id,proof:forged}),/signature/);
 await assert.rejects(f.store.hostMigration(null,f.otherId,'accept',{id,proof}));
 await f.store.remoteLocal(f.projectId,'revoke-peer',{fingerprint:f.peers.peer.fingerprint});assert.equal((await f.store.hostMigration(null,f.projectId,'list',{})).records[0].status,'invalidated');await assert.rejects(f.store.hostMigration(null,f.projectId,'accept',{id,proof}));
});

test('migration prepare write failure is atomic; expiry and forged stored statements fail closed',async t=>{
 const f=await fixture(t);await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.peer.principalId,role:'admin'});const id=randomUUID(),request={id,successorFingerprint:f.peers.peer.fingerprint};
 f.failWrite();await assert.rejects(f.store.hostMigration(null,f.projectId,'propose',request),/atomic write/);assert.equal((await f.store.hostMigration(null,f.projectId,'list',{})).records.length,0);
 const view=await f.store.hostMigration(null,f.projectId,'propose',request),offer=view.records[0].offer;
 const {validateOffer}=await import('./host-migration.mjs');assert.throws(()=>validateOffer(offer,offer.statement.expiresAt),/expired/);
 const now=Date.now();t.mock.method(Date,'now',()=>now+3600001);assert.equal((await f.store.hostMigration(null,f.projectId,'list',{})).records[0].status,'expired');await assert.rejects(f.store.hostMigration(null,f.projectId,'cancel',{id}));t.mock.restoreAll();
 const file=path.join(f.root,'host.json'),data=JSON.parse(await fs.readFile(file,'utf8'));data.hostMigrations.records[0].offer.statement.epoch=99;await fs.writeFile(file,JSON.stringify(data));const original=await fs.readFile(file,'utf8');await assert.rejects(f.store.hostMigration(null,f.projectId,'list',{}),/corrupt/);assert.equal(await fs.readFile(file,'utf8'),original);
});
test('selected-file verification binds consent without claiming complete recovery',async t=>{
 const f=await fixture(t);const now=Date.now()-10000;f.sources.selectedRecovery={snapshots:[{id:randomUUID(),projectId:f.projectId,verification:{verifiedAt:now,expiresAt:now+300000,sourceDigest:'a'.repeat(64),status:'VERIFIED',coverage:'selected-files-only',proof:'protected-decryption-and-live-hash-match',completeRecovery:false}}]};
 let p=await f.prepare();p=first(await f.peers.attacker.query(f.decision(p,'approve')));p=first(await f.peers.peer.query(f.decision(p,'accept')));const reply=await f.call('list');const checks=reply.readiness.find(r=>r.planId===p.id).checks;assert.equal(checks.find(c=>c.code==='recovery-selected-files').status,'PASS');assert.equal(checks.find(c=>c.code==='recovery-capability').status,'UNKNOWN');
 f.sources.selectedRecovery.snapshots[0].verification.status='STALE';const stale=(await f.call('list')).records.find(r=>r.id===p.id);assert.equal(latest(stale).status,'stale');f.restart();assert.equal(latest((await f.call('list')).records.find(r=>r.id===p.id)).status,'stale');
});

test('author-offered work is atomically reassigned only after successor acceptance with durable retries',async t=>{
 const f=await fixture(t),{createIntentionStore}=await import('./intention-store.mjs'),file=path.join(f.root,'intentions.json');let service=createIntentionStore(file,f.store);
 const recordId=randomUUID(),fields={description:'Finish scoped component',paths:['src/component.ts'],modules:[],hours:1};
 const call=(fp,action,operation,projectId=f.projectId)=>service.handle(fp,{version:1,action,projectId,...(operation?{operation}:{since:0})});
 await call(null,'intent-mutate',{id:randomUUID(),recordId,baseVersion:0,kind:'create',fields});
 const offer={id:randomUUID(),recordId,baseVersion:1,kind:'offer',successorId:f.peers.peer.principalId};await call(null,'intent-handoff',offer);
 const accept={id:randomUUID(),recordId,baseVersion:2,kind:'accept'};await assert.rejects(call(f.peers.attacker.fingerprint,'intent-handoff',accept));
 await call(f.peers.peer.fingerprint,'intent-handoff',accept);service=createIntentionStore(file,f.store);
 assert.equal((await call(f.peers.peer.fingerprint,'intent-handoff',accept)).replayed,true);
 const record=(await call(null,'intent-sync')).records[0];assert.equal(record.participantId,f.peers.peer.principalId);assert.equal(record.handoffs[0].status,'accepted');assert.equal(record.handoffs[0].fromId,f.owner);const {dnaCandidates,validDnaEvent}=await import('../../packages/core/project-dna.mjs');const candidates=dnaCandidates({intentions:[record]}).events;assert(candidates.some(e=>e.facts.action==='work-handoff'));for(const [i,e]of candidates.entries())validDnaEvent({...e,schemaVersion:1,id:randomUUID(),projectId:f.projectId,sequence:i+1,observedAt:new Date().toISOString()});assert(derivePulse({intentions:[record]}).some(e=>e.key==='work-handoff:'+offer.id));
 await assert.rejects(call(null,'intent-mutate',{id:randomUUID(),recordId,baseVersion:record.version,kind:'resolve'}));
 await assert.rejects(call(null,'intent-handoff',offer,f.otherId));
 await call(f.peers.peer.fingerprint,'intent-mutate',{id:randomUUID(),recordId,baseVersion:record.version,kind:'resolve'});
 assert.equal((await f.store.snapshot(f.projectId)).members.find(m=>m.principalId===f.owner).role,'owner');
});
test('work handoff revision, cancellation, expiry and revoked contributors cannot reassign work',async t=>{
 const f=await fixture(t),{createIntentionStore}=await import('./intention-store.mjs');let now=Date.now();const service=createIntentionStore(path.join(f.root,'intentions.json'),f.store,()=>now),recordId=randomUUID();
 const call=(fp,kind,baseVersion,extra={})=>service.handle(fp,{version:1,action:'intent-handoff',projectId:f.projectId,operation:{id:randomUUID(),recordId,baseVersion,kind,...extra}});
 await service.handle(null,{version:1,action:'intent-mutate',projectId:f.projectId,operation:{id:randomUUID(),recordId,baseVersion:0,kind:'create',fields:{description:'Work',paths:['work.txt'],modules:[],hours:2}}});
 await call(null,'offer',1,{successorId:f.peers.peer.principalId});await assert.rejects(call(f.peers.peer.fingerprint,'accept',1));await call(null,'cancel',2);await assert.rejects(call(f.peers.peer.fingerprint,'accept',3));
 await call(null,'offer',3,{successorId:f.peers.peer.principalId});now+=3600001;await assert.rejects(call(f.peers.peer.fingerprint,'accept',4));
 const sync=()=>service.handle(null,{version:1,action:'intent-sync',projectId:f.projectId,since:0});let record=(await sync()).records[0];assert.equal(record.participantId,f.owner);assert.equal(record.handoffs.at(-1).status,'expired');
 await call(null,'offer',record.version,{successorId:f.peers.peer.principalId});await f.store.remoteLocal(f.projectId,'revoke-peer',{fingerprint:f.peers.peer.fingerprint});record=(await sync()).records[0];assert.equal(record.handoffs.at(-1).status,'revoked');assert.equal(record.participantId,f.owner);
});

test('independent peer preauthorization is signed, scoped and durable without changing active trust pins',async t=>{
 const f=await fixture(t);await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.peer.principalId,role:'admin'});
 const id=randomUUID(),view=await f.store.hostMigration(null,f.projectId,'propose',{id,successorFingerprint:f.peers.peer.fingerprint}),offer=view.records[0].offer;
 const acceptance=await f.peers.peer.store.hostMigration(null,f.peers.peer.id,'sign-acceptance',{offer});await f.store.hostMigration(null,f.projectId,'accept',{id,proof:acceptance});
 const before=await f.peers.attacker.store.remoteStatus();const receipt=await f.peers.attacker.store.hostMigration(null,f.peers.attacker.id,'peer-preauthorize',{offer,acceptance});
 f.failWrite();await assert.rejects(f.store.hostMigration(null,f.projectId,'record-peer',{receipt}),/atomic write/);assert.equal((await f.store.hostMigration(null,f.projectId,'list',{})).peerDecisions.length,0);
 const result=await f.store.hostMigration(null,f.projectId,'record-peer',{receipt});assert.equal(result.peerDecisions.length,1);assert.equal(result.peerReadiness[0].peers[0].state,'preauthorized');assert.equal(result.cutoverAvailable,false);assert.deepEqual(await f.peers.attacker.store.remoteStatus(),before);
 assert.equal((await f.store.hostMigration(null,f.projectId,'record-peer',{receipt})).peerDecisions.length,1);
 const forged=structuredClone(receipt);forged.decision.decision='reject';await assert.rejects(f.store.hostMigration(null,f.projectId,'record-peer',{receipt:forged}),/signature/);
 await assert.rejects(f.peers.attacker.store.hostMigration(null,f.peers.attacker.id,'peer-reject',{offer,acceptance}),/bound/);await assert.rejects(f.store.hostMigration(null,f.otherId,'record-peer',{receipt}));
 await f.store.remoteLocal(f.projectId,'revoke-peer',{fingerprint:f.peers.attacker.fingerprint});await assert.rejects(f.store.hostMigration(null,f.projectId,'record-peer',{receipt}));
});

test('authoritative responsibility changes invalidate consent across restart and project scope stays isolated',async t=>{
 const f=await fixture(t);f.sources.responsibilities={projectId:f.projectId,revision:1,items:[]};let p=await f.prepare();
 p=first(await f.peers.attacker.query(f.decision(p,'approve')));p=first(await f.peers.peer.query(f.decision(p,'accept')));
 f.sources.responsibilities={projectId:f.projectId,revision:2,items:[{category:'testing-review',id:randomUUID(),participants:[f.departing],state:'retest-requested'}]};
 f.restart();const view=await f.call('list');validateGuardianReply(view,{projectId:f.projectId});
 const current=first(view);assert.equal(latest(current).status,'stale');assert(current.assessment.risks.some(r=>r.code==='testing-review'&&r.state==='BLOCKED'));
 assert.equal(view.readiness[0].executionAvailable,false);
 const other=await f.call('create',{id:randomUUID(),planId:randomUUID(),baseVersion:0,departingId:f.owner,proposal:'remove-membership',actions:[...PROPOSED_ACTIONS]},{projectId:f.otherId});
 assert(!first(other).assessment.risks.some(r=>r.code==='testing-review'));assert(first(other).assessment.risks.some(r=>r.code==='testing-inventory-unavailable'));
 const dna=createDnaStore(path.join(f.root,'responsibility-dna.json'),f.store,{protection:f.protection,collect:async()=>({guardian:await f.guardian().observations(null,{projectId:f.projectId})})});
 const history=await dna.handle(null,{version:1,action:'dna-read',projectId:f.projectId,since:0});assert(history.events.some(e=>e.facts.action==='stale'&&e.facts.blockers>0));
});

test('peer rejection and migration history survive restart; revoked or expired preauthorization never changes pins',async t=>{
 const f=await fixture(t);await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.peer.principalId,role:'admin'});
 const id=randomUUID(),offer=(await f.store.hostMigration(null,f.projectId,'propose',{id,successorFingerprint:f.peers.peer.fingerprint})).records[0].offer;
 const acceptance=await f.peers.peer.store.hostMigration(null,f.peers.peer.id,'sign-acceptance',{offer});await f.store.hostMigration(null,f.projectId,'accept',{id,proof:acceptance});
 assert.equal((await f.store.hostMigration(null,f.projectId,'list',{})).peerReadiness[0].peers[0].state,'pending');
 const receipt=await f.peers.attacker.store.hostMigration(null,f.peers.attacker.id,'peer-reject',{offer,acceptance});await f.store.hostMigration(null,f.projectId,'record-peer',{receipt});
 const reopened=createCollaborationStore(path.join(f.root,'host.json'),async()=>({projects:[{id:f.projectId,name:'Project'},{id:f.otherId,name:'Other'}]}),undefined,f.protection);
 const view=await reopened.hostMigration(null,f.projectId,'list',{});assert.equal(view.peerReadiness[0].peers[0].state,'rejected');assert.equal(view.authorityTransferred,false);
 const migration=await reopened.migrationHistory(null,f.projectId);const {dnaCandidates,validDnaEvent}=await import('../../packages/core/project-dna.mjs');
 const events=dnaCandidates({migration}).events;assert(events.some(e=>e.facts.action==='migration-peer-decision'&&e.facts.status==='reject'));
 for(const [i,e]of events.entries())validDnaEvent({...e,schemaVersion:1,id:randomUUID(),projectId:f.projectId,sequence:i+1,observedAt:new Date().toISOString()});
 assert.equal((await reopened.migrationHistory(null,f.otherId)).length,0);assert.equal((await reopened.migrationHistory(f.peers.attacker.fingerprint,f.projectId)).length,0);
 const forged=structuredClone(receipt);forged.peerCertificate=f.peers.peer.certificate;forged.decision.peerFingerprint=f.peers.peer.fingerprint;
 const {sign}=await import('node:crypto');forged.signature=sign('sha256',Buffer.from(JSON.stringify(['EchoDrop host transition v1','peer-decision',forged.decision])),testCredentials.peer.key).toString('base64');
 await assert.rejects(reopened.hostMigration(null,f.projectId,'record-peer',{receipt:forged}),/scope or pin/);
 const future=structuredClone(receipt);future.decision.at=offer.statement.createdAt+3500000;future.signature=sign('sha256',Buffer.from(JSON.stringify(['EchoDrop host transition v1','peer-decision',future.decision])),testCredentials.attacker.key).toString('base64');
 await assert.rejects(reopened.hostMigration(null,f.projectId,'record-peer',{receipt:future}),/scope or pin/);
 t.mock.method(Date,'now',()=>offer.statement.expiresAt+1);assert.equal((await reopened.hostMigration(null,f.projectId,'list',{})).peerReadiness[0].peers[0].state,'inactive');
 await assert.rejects(reopened.hostMigration(null,f.projectId,'record-peer',{receipt}),/expired/);t.mock.restoreAll();
 await reopened.remoteLocal(f.projectId,'revoke-peer',{fingerprint:f.peers.attacker.fingerprint});assert.equal((await reopened.hostMigration(null,f.projectId,'list',{})).peerReadiness[0].peers[0].state,'revoked');
});

test('persisted work inventory follows accepted reassignment and explicit completion without leaking other projects',async t=>{
 const f=await fixture(t),{createIntentionStore}=await import('./intention-store.mjs');const file=path.join(f.root,'work.json'),service=createIntentionStore(file,f.store),id=randomUUID(),scope={projectId:f.projectId};
 const call=(fp,action,operation)=>service.handle(fp,{version:1,action,...scope,operation});
 await call(null,'intent-mutate',{id:randomUUID(),recordId:id,baseVersion:0,kind:'create',fields:{description:'PRIVATE',paths:['work.txt'],modules:[],hours:1}});
 assert.deepEqual((await service.responsibilities(null,scope)).items[0].participants,[f.owner]);
 await call(null,'intent-handoff',{id:randomUUID(),recordId:id,baseVersion:1,kind:'offer',successorId:f.peers.peer.principalId});
 await call(f.peers.peer.fingerprint,'intent-handoff',{id:randomUUID(),recordId:id,baseVersion:2,kind:'accept'});
 const reopened=createIntentionStore(file,f.store);const inventory=await reopened.responsibilities(null,scope);assert.deepEqual(inventory.items[0].participants,[f.peers.peer.principalId]);assert(!JSON.stringify(inventory).includes('PRIVATE'));
 assert.equal((await reopened.responsibilities(null,{projectId:f.otherId})).items.length,0);await assert.rejects(reopened.responsibilities(f.peers.peer.fingerprint,scope));
 await call(f.peers.peer.fingerprint,'intent-mutate',{id:randomUUID(),recordId:id,baseVersion:3,kind:'resolve'});assert.equal((await reopened.responsibilities(null,scope)).items.length,0);
});

test('pending invitations and associated team administration are authoritative departure blockers',async t=>{
 const f=await fixture(t);f.sources.responsibilities={projectId:f.projectId,revision:0,items:[]};
 const teamId=(await f.store.execute(f.projectId,{action:'create-team',displayName:'Continuity team'})).teams[0].id;
 await f.store.execute(f.projectId,{action:'add-team-member',teamId,principalId:f.departing,role:'admin'});
 let p=await f.prepare();assert(p.assessment.risks.some(r=>r.code==='team-administration'));
 await f.store.execute(f.projectId,{action:'change-team-member',teamId,principalId:f.departing,role:'member'});
 const changed=first(await f.call('list'));assert.equal(latest(changed).status,'stale');assert(!changed.assessment.risks.some(r=>r.code==='team-administration'));
 const draft=(await f.store.execute(f.projectId,{action:'prepare-invitation-draft',recipientId:f.departing,role:'member',expiresAt:null})).invitationDrafts.at(-1);
 assert(first(await f.call('list')).assessment.risks.some(r=>r.code==='pending-invitation'));
 await f.store.execute(f.projectId,{action:'revoke-invitation-draft',invitationId:draft.id});
 f.restart();assert(!first(await f.call('list')).assessment.risks.some(r=>r.code==='pending-invitation'));
});

test('migration peer action reaches trusted native IPC with explicit approval and cancellation',async t=>{
 const f=await fixture(t);await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.peer.principalId,role:'admin'});
 const offer=(await f.store.hostMigration(null,f.projectId,'propose',{id:randomUUID(),successorFingerprint:f.peers.peer.fingerprint})).records[0].offer;
 const acceptance=await f.peers.peer.store.hostMigration(null,f.peers.peer.id,'sign-acceptance',{offer});
 let allow=false,dialogs=0;const handlers=new Map();const {installRemoteCollaboration}=await import('./remote-ipc.cjs');
 installRemoteCollaboration({ipcMain:{handle:(name,fn)=>handlers.set(name,fn)},trusted:e=>{if(!e.trusted)throw Error('Untrusted renderer');},getStore:async()=>f.peers.attacker.store,getProjects:async()=>({projects:[]}),restoreProjectMetadata:async()=>{throw Error('Not requested');},recoveryHistory:async()=>[],parent:()=>null,dialog:{showMessageBox:async()=>{dialogs++;return{response:allow?1:0};}},contentDirectory:()=>path.join(f.root,'ipc-content'),safeStorage:{isEncryptionAvailable:()=>false}});
 const handler=handlers.get('workspace:remote-collaboration'),args=[f.peers.attacker.id,'migration-peer-reject',{offer,acceptance}];
 await assert.rejects(handler({},...args),/Untrusted/);assert.equal(dialogs,0);
 await assert.rejects(handler({trusted:true},...args),/cancelled/);assert.equal(dialogs,1);
 allow=true;const result=await handler({trusted:true},...args);assert.equal(result.decision.decision,'reject');assert.equal(result.decision.localProjectId,f.peers.attacker.id);
 await f.store.hostMigration(null,f.projectId,'accept',{id:offer.statement.id,proof:acceptance});const recorded=await f.store.hostMigration(null,f.projectId,'record-peer',{receipt:result});assert.equal(recorded.peerReadiness[0].peers[0].state,'rejected');
 assert.equal((await handler({trusted:true},f.peers.attacker.id,'migration-list',{})).historyCaptureIncomplete,true);
 assert.equal((await f.peers.attacker.store.hostMigration(null,f.peers.attacker.id,'peer-reject',{offer,acceptance})).signature,result.signature);
 await assert.rejects(handler({trusted:true},f.otherId,'migration-peer-reject',{offer,acceptance}));
});

test('bug assignment handoff accepts the authenticated successor through actual TLS controller and IPC',async t=>{
 const f=await fixture(t),{createTestingLabStore}=await import('./testing-lab-store.mjs'),{labFields}=await import('../../packages/core/testing-lab.mjs');let lab=createTestingLabStore(path.join(f.root,'testing.json'),f.store,{protection:f.protection});
 const q={version:1,projectId:f.projectId},id=randomUUID();const read=()=>lab.handle(null,{...q,action:'testing-read'});
 const local=async(kind,value,fields)=>{const v=await read(),r=v.records.find(r=>r.id===id);return lab.handle(null,{...q,action:'testing-mutate',operation:{id:randomUUID(),recordId:id,kind,baseVersion:r?.version??0,authorityRevision:v.authorityRevision,value,...(fields?{fields}:{})}});};
 await local('create',{kind:'bug'},labFields('bug',{title:'Continuity assignment'}));await local('bug-action',{action:'triage'});await local('bug-action',{action:'assign',assignee:f.owner});await local('bug-handoff',{action:'offer',successorId:f.peers.peer.principalId});
 const server=createRemoteTransport(f.store,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,(fp,q)=>lab.handle(fp,q)),client=createRemoteTransport(f.peers.peer.store);const {port}=await server.start();t.after(async()=>{await server.stop();await client.stop();});
 const {createTestingLabController}=await import('./testing-lab-controller.cjs');const controller=createTestingLabController({getStore:async()=>f.peers.peer.store,getLab:async()=>{throw Error('Remote test must use TLS');},service:async()=>client,getProjects:async()=>({projects:[]}),directory:()=>path.join(f.root,'peer-controller'),safeStorage:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()},dialog:{},parent:()=>null});t.after(()=>controller.close());
 let handler;const {installSecureContent}=await import('./secure-content-ipc.cjs');installSecureContent({ipcMain:{handle:(_name,fn)=>handler=fn},trusted:e=>{if(!e.trusted)throw Error('Untrusted renderer');},getStore:async()=>f.peers.peer.store,testingController:controller});
 const target={mode:'remote',projectId:f.projectId,fingerprint:f.peers.host.fingerprint,host:'127.0.0.1',port};
 const v=await handler({trusted:true},f.peers.peer.id,'lab-read',{target});const operation={id:randomUUID(),kind:'bug-handoff',recordId:id,baseVersion:v.records[0].version,authorityRevision:v.authorityRevision,value:{action:'accept'}};
 await assert.rejects(handler({},f.peers.peer.id,'lab-mutate',{target,operation}),/Untrusted/);
 await handler({trusted:true},f.peers.peer.id,'lab-mutate',{target,operation});lab=createTestingLabStore(path.join(f.root,'testing.json'),f.store,{protection:f.protection});
 const bug=(await read()).records[0];assert.equal(bug.fields.assignee,f.peers.peer.principalId);assert.equal(bug.handoffs[0].decidedBy,f.peers.peer.principalId);assert.equal((await handler({trusted:true},f.peers.peer.id,'lab-pending',{target})).length,0);
 const history=await read();assert(history.audit.some(a=>a.kind==='bug-handoff'&&a.actorId===f.peers.peer.principalId));
 await f.store.remoteLocal(f.projectId,'revoke-peer',{fingerprint:f.peers.peer.fingerprint});await assert.rejects(handler({trusted:true},f.peers.peer.id,'lab-read',{target}));
});

async function migrationInstallationFixture(t,setupSource){
 const f=await fixture(t),{createProjectRegistry}=await import('./project-registry.mjs');const registry=createProjectRegistry(path.join(f.root,'successor-projects.json'));
 const destination=await registry.create({name:'Destination before installation',description:'Local description',type:'Team Project',origin:'new'});let failReceipt=false;
 const io={...fs,rename:async(...args)=>{if(failReceipt&&args[1]===path.join(f.root,'peer.json')){failReceipt=false;throw Error('Injected lost installation receipt');}return fs.rename(...args);}};
 if(setupSource)await setupSource(f);
 const make=()=>createCollaborationStore(path.join(f.root,'peer.json'),()=>registry.list(),io,f.protection);let successor=make();await successor.snapshot(destination.id);
 await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.peer.principalId,role:'admin'});const id=randomUUID();
 const offer=(await f.store.hostMigration(null,f.projectId,'propose',{id,successorFingerprint:f.peers.peer.fingerprint})).records[0].offer;
 const proof=await successor.hostMigration(null,destination.id,'sign-acceptance',{offer});await f.store.hostMigration(null,f.projectId,'accept',{id,proof});
 const pkg=await f.store.hostMigration(null,f.projectId,'export-state',{id});
 const prepare=()=>successor.hostMigration(null,destination.id,'prepare-state-install',{package:pkg});
 const install=()=>successor.installMigrationState(destination.id,id,(q,a)=>registry.restoreMetadata(q,a),(p,a)=>registry.recoveryHistory(p,a));
 return {f,registry,destination,id,offer,pkg,prepare,install,get successor(){return successor;},failReceipt:()=>failReceipt=true,restart:()=>successor=make()};
}
test('successor installs only signed display metadata with a durable scoped receipt and unchanged identity',async t=>{
 const x=await migrationInstallationFixture(t),before=await x.successor.remoteStatus();const staged=await x.prepare();assert.equal(staged.request.projectId,x.destination.id);assert.equal(staged.package.offer.statement.projectId,x.f.projectId);
 const result=await x.install();assert.equal(result.scope,'display-metadata-only');assert.equal(result.authorityTransferred,false);
 const project=(await x.registry.list()).projects[0];assert.equal(project.id,x.destination.id);assert.equal(project.name,'Project');assert.equal(project.type,x.destination.type);assert.deepEqual(await x.successor.remoteStatus(),before);
 x.restart();const retry=await x.install();assert.equal(retry.replayed,true);assert.equal(retry.receipt.id,result.receipt.id);
 assert.equal((await x.successor.snapshot(x.destination.id)).members.length,1);assert.notEqual(project.id,x.f.projectId);
});
test('successor metadata install reconciles interrupted receipt persistence after authorization expiry',async t=>{
 const x=await migrationInstallationFixture(t);await x.prepare();x.failReceipt();await assert.rejects(x.install(),/lost installation receipt/);assert.equal((await x.registry.list()).projects[0].name,'Project');
 x.restart();t.mock.method(Date,'now',()=>x.offer.statement.expiresAt+1);const recovered=await x.install();assert.equal(recovered.replayed,true);assert.equal(recovered.authorityTransferred,false);t.mock.restoreAll();
 assert.equal((await x.successor.hostMigration(null,x.destination.id,'prepare-state-install',{package:x.pkg})).receipt.id,x.id);
});
test('state installation rejects forgery scope rebinding stale destination and revoked source trust',async t=>{
 const x=await migrationInstallationFixture(t),forged=structuredClone(x.pkg);forged.patch.name='Forged';await assert.rejects(x.successor.hostMigration(null,x.destination.id,'prepare-state-install',{package:forged}),/signature/);
 const other=await x.registry.create({name:'Other destination',type:'Personal Project',origin:'new'});await x.successor.snapshot(other.id);await assert.rejects(x.successor.hostMigration(null,other.id,'prepare-state-install',{package:x.pkg}),/acceptance/);
 await x.prepare();await x.registry.update(x.destination.id,{name:'Concurrent edit'},x.destination.updatedAt);await assert.rejects(x.install(),/stale/);
 await x.successor.remoteLocal(x.destination.id,'revoke-peer',{fingerprint:x.f.peers.host.fingerprint});await assert.rejects(x.install(),/denied/);assert.equal((await x.registry.list()).projects.find(p=>p.id===x.destination.id).name,'Concurrent edit');
});

test('newer successor epoch fences obsolete metadata writes and native installation requires reviewed confirmation',async t=>{
 const x=await migrationInstallationFixture(t);await x.prepare();
 await x.f.store.hostMigration(null,x.f.projectId,'cancel',{id:x.id});const id=randomUUID(),offer=(await x.f.store.hostMigration(null,x.f.projectId,'propose',{id,successorFingerprint:x.f.peers.peer.fingerprint})).records.at(-1).offer;
 const proof=await x.successor.hostMigration(null,x.destination.id,'sign-acceptance',{offer});await x.f.store.hostMigration(null,x.f.projectId,'accept',{id,proof});
 await assert.rejects(x.install(),/epoch/);assert.equal((await x.registry.list()).projects[0].name,x.destination.name);
 const pkg=await x.f.store.hostMigration(null,x.f.projectId,'export-state',{id});await x.successor.hostMigration(null,x.destination.id,'prepare-state-install',{package:pkg});
 const {installRemoteCollaboration}=await import('./remote-ipc.cjs');const handlers=new Map();let approved=false,preview;
 installRemoteCollaboration({ipcMain:{handle:(k,h)=>handlers.set(k,h)},trusted:e=>{if(!e.trusted)throw Error('untrusted');},getStore:async()=>x.successor,getProjects:()=>x.registry.list(),restoreProjectMetadata:(r,a)=>x.registry.restoreMetadata(r,a),recoveryHistory:(id,a)=>x.registry.recoveryHistory(id,a),parent:()=>null,dialog:{showMessageBox:async (_parent,options)=>{preview=JSON.parse(options.detail);return {response:approved?1:0};}},contentDirectory:()=>path.join(x.f.root,'state-ipc'),safeStorage:{isEncryptionAvailable:()=>false}});
 const action=()=>handlers.get('workspace:remote-collaboration')({trusted:true},x.destination.id,'migration-install-state',{id});await assert.rejects(action(),/cancelled/);assert.equal(preview.sourceProjectId,x.f.projectId);assert.equal(preview.destinationProjectId,x.destination.id);assert(preview.fields.some(f=>f.field==='name'&&f.before===x.destination.name&&f.after==='Project'));
 approved=true;const receipt=await action();assert.equal(receipt.authorityTransferred,false);assert.equal((await x.registry.list()).projects[0].name,'Project');
 const history=await x.successor.migrationHistory(null,x.destination.id);assert(history.some(e=>e.action==='migration-metadata-installed'));
});

async function revocationCommand(f,principalId=f.peers.peer.principalId){return {action:'change-project-member',principalId,remove:true,operationId:randomUUID(),authorityRevision:(await f.store.snapshot(f.projectId)).authorityRevision};}
function reopenedCollaboration(f){return createCollaborationStore(path.join(f.root,'host.json'),async()=>({projects:[{id:f.projectId,name:'Project'},{id:f.otherId,name:'Other'}]}),undefined,f.protection);}

test('project revocation atomically removes scoped access and invitations with durable retries and isolated history',async t=>{
 const f=await fixture(t),peer=f.peers.peer;
 const team=(await f.store.execute(f.projectId,{action:'create-team',displayName:'Shared roster'})).teams.at(-1);
 await f.store.execute(f.projectId,{action:'add-team-member',teamId:team.id,principalId:peer.principalId,role:'member'});
 await f.store.execute(f.otherId,{action:'associate-team',teamId:team.id});
 const invite=(await f.store.execute(f.otherId,{action:'prepare-invitation-draft',recipientId:peer.principalId,role:'member',expiresAt:null})).invitationDrafts.at(-1);
 await f.store.remoteLocal(f.otherId,'offer',{invitationId:invite.id});await f.store.remoteRequest(peer.fingerprint,{version:1,action:'accept',invitationId:invite.id});
 const context=(await f.store.execute(f.projectId,{action:'create-context',name:'Context',purpose:''})).contexts.at(-1);
 await f.store.execute(f.projectId,{action:'add-context-member',contextId:context.id,principalId:peer.principalId,role:'member'});
 const command=await revocationCommand(f),[a,b]=await Promise.all([f.store.execute(f.projectId,command),f.store.execute(f.projectId,command)]),receipt=a.revocationReceipt;
 assert.deepEqual(b.revocationReceipt,receipt);assert.equal(receipt.scope,'project-access-only');assert.equal(receipt.departureComplete,false);assert.equal(receipt.hostAuthorityTransferred,false);assert(receipt.contextIds.includes(context.id));assert(receipt.invitationIds.length>0);
 assert.equal(a.members.find(m=>m.principalId===peer.principalId).status,'removed');assert.equal(a.contexts.find(c=>c.id===context.id).members.find(m=>m.principalId===peer.principalId).status,'removed');
 await assert.rejects(peer.query({}),/denied|invitation|access/i);
 await assert.rejects(f.store.withContentAuthority(peer.fingerprint,f.projectId,undefined,a=>a));
 assert.equal((await f.store.withContentAuthority(peer.fingerprint,f.otherId,undefined,a=>a)).canWrite,true);
 assert.equal((await f.store.snapshot(f.otherId)).teams[0].members.find(m=>m.principalId===peer.principalId).status,'active');
 const reopened=reopenedCollaboration(f);assert.deepEqual((await reopened.execute(f.projectId,command)).revocationReceipt,receipt);assert.equal((await reopened.snapshot(f.projectId)).revocationReceipts.length,1);
 assert.deepEqual(await reopened.revocationHistory(null,f.otherId),[]);await assert.rejects(reopened.revocationHistory(peer.fingerprint,f.projectId));
 const collect=async(fp,q)=>({revocations:await reopened.revocationHistory(fp,q.projectId)});
 const dna=createDnaStore(path.join(f.root,'revocation-dna.json'),reopened,{protection:f.protection,collect});const query={version:1,action:'dna-read',projectId:f.projectId,since:0,limit:50};
 assert((await dna.handle(null,query)).events.some(e=>e.sourceId===receipt.id&&e.facts.action==='project-access-revoked'));
 assert.equal((await dna.handle(null,{...query,projectId:f.otherId})).events.length,0);
 const {createPulseStore}=await import('./pulse-store.mjs');const pulse=createPulseStore(path.join(f.root,'revocation-pulse.json'),reopened,{protection:f.protection,collect:async(fp,q)=>({intentions:[],contracts:[],environments:[],transfers:[],...await collect(fp,q)})});
 const pulseReply=await pulse.handle(null,{version:1,action:'pulse-sync',projectId:f.projectId,since:0});assert(pulseReply.records.some(r=>r.evidence.includes('device obligations')));
 const {findProjectContext}=await import('./context-finder.mjs');const found=await findProjectContext(reopened,f.projectId,undefined,'revoked',{history:async()=>({items:(await dna.handle(null,query)).events.map(e=>({id:e.id,title:e.facts.action,summary:e.at}))})});assert.equal(found.results.length,1);
});

test('project revocation failed commit changes nothing and restart rejects conflicting or stale retries',async t=>{
 const f=await fixture(t),command=await revocationCommand(f),before=await fs.readFile(path.join(f.root,'host.json'),'utf8');
 f.failWrite();await assert.rejects(f.store.execute(f.projectId,command),/atomic write failure/);assert.equal(await fs.readFile(path.join(f.root,'host.json'),'utf8'),before);
 const receipt=(await f.store.execute(f.projectId,command)).revocationReceipt;const restarted=reopenedCollaboration(f);
 assert.deepEqual((await restarted.execute(f.projectId,Object.fromEntries(Object.entries(command).reverse()))).revocationReceipt,receipt);
 await assert.rejects(restarted.execute(f.projectId,{...command,principalId:f.departing}),/retry/);
 await assert.rejects(restarted.execute(f.otherId,command),/retry/);
 await assert.rejects(restarted.execute(f.projectId,{...command,operationId:randomUUID()}),/stale/);
 assert.equal((await restarted.revocationHistory(null,f.projectId)).length,1);
});

test('project revocation revokes browser grant and old receipt cannot remove newly authorized membership',async t=>{
 const f=await fixture(t),fingerprint='a'.repeat(64),approvalRevision=(await f.store.snapshot(f.projectId)).authorityRevision;
 const grant=await f.store.browserMembership(f.projectId,{fingerprint,name:'Browser',approvalRevision},'accept');
 assert.equal((await f.store.withContentAuthority('browser:'+fingerprint,f.projectId,undefined,a=>a)).canWrite,true);
 const command=await revocationCommand(f,grant.principalId),result=await f.store.execute(f.projectId,command);
 assert.deepEqual(result.revocationReceipt.browserGrantIds,[grant.principalId]);await assert.rejects(f.store.withContentAuthority('browser:'+fingerprint,f.projectId,undefined,a=>a));
 await f.store.execute(f.projectId,{action:'add-project-member',principalId:grant.principalId,role:'member'});
 const retried=await reopenedCollaboration(f).execute(f.projectId,command);assert.equal(retried.revocationEffective,false);assert.equal(retried.members.find(m=>m.principalId===grant.principalId).status,'active');
 await assert.rejects(f.store.withContentAuthority('browser:'+fingerprint,f.projectId,undefined,a=>a));
});

test('project revocation preserves host and context ownership gates and rejects unauthorized execution',async t=>{
 const f=await fixture(t),command=await revocationCommand(f);
 await assert.rejects(f.store.executeAs(f.projectId,f.peers.peer.principalId,command),/permission/);
 await assert.rejects(f.store.execute(f.projectId,await revocationCommand(f,f.owner)),/owner|administrator/);
 await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.peer.principalId,role:'admin'});
 await assert.rejects(f.store.execute(f.projectId,command),/stale/);
 const context=(await f.store.executeAs(f.projectId,f.peers.peer.principalId,{action:'create-context',name:'Owned context',purpose:''})).contexts.at(-1);
 const current=await revocationCommand(f),before=await fs.readFile(path.join(f.root,'host.json'),'utf8');await assert.rejects(f.store.execute(f.projectId,current),/context owner/);assert.equal(await fs.readFile(path.join(f.root,'host.json'),'utf8'),before);
 assert.equal((await f.store.snapshotAs(f.projectId,f.peers.peer.principalId)).contexts.find(c=>c.id===context.id).members[0].status,'active');assert.equal((await f.store.revocationHistory(null,f.projectId)).length,0);
});

async function approvedRosterDeparture(f,extra={}){let p=await f.prepare(extra);const pick=r=>r.records.find(r=>r.id===p.id);p=pick(await f.peers.attacker.query(f.decision(p,'approve')));return pick(await f.peers.peer.query(f.decision(p,'accept')));}
test('roster departure completes through real service inventories with atomic receipt and restart reconciliation',async t=>{
 const f=await fixture(t,true),p=await approvedRosterDeparture(f),operation={id:randomUUID(),planId:p.id,baseVersion:p.version};
 const remote=await f.peers.peer.query({});assert(remote.departureReadiness[0].blockers.includes('authoritative-inventory-unavailable'));
 const before=await f.call('list');assert.equal(before.departureReadiness[0].eligible,true);assert.equal(before.readiness[0].ready,false);
 f.interruptReply();await assert.rejects(f.call('departure-execute',operation),/interrupted departure reply/);
 assert.equal((await f.store.snapshot(f.projectId)).members.find(m=>m.principalId===f.departing).status,'removed');
 f.restart();const results=await Promise.all([f.call('departure-execute',operation),f.call('departure-execute',operation)]),receipt=results[0].records[0].departureReceipt;
 assert.equal(receipt.departureComplete,true);assert.equal(receipt.scope,'project-membership');assert.equal(receipt.guardian.policy,'never-provisioned-project-member/v1');assert.equal(receipt.hostAuthorityTransferred,false);assert.deepEqual(results[1].records[0].departureReceipt,receipt);validateGuardianReply(results[0],{projectId:f.projectId});
 await assert.rejects(f.call('cancel',{id:randomUUID(),planId:p.id,baseVersion:p.version}),/immutable/);await assert.rejects(f.call('departure-execute',{...operation,id:randomUUID()}),/receipt/);
 assert.equal((await f.store.revocationHistory(null,f.projectId)).length,1);
 const {dnaCandidates}=await import('../../packages/core/project-dna.mjs'),revocations=await f.store.revocationHistory(null,f.projectId);assert(dnaCandidates({revocations}).events.some(e=>e.facts.action==='roster-departure'));assert(derivePulse({revocations}).some(e=>e.evidence.includes('Verified empty')));
});
test('roster departure keeps offline device members blocked and never treats revocation as decommission',async t=>{
 const f=await fixture(t,true);
 const plan=await f.prepare({departingId:f.peers.peer.principalId,successorId:f.peers.attacker.principalId});
 const reply=await f.call('list'),assessment=reply.departureReadiness.find(r=>r.planId===plan.id);assert.equal(assessment.eligible,false);assert(assessment.blockers.includes('device-history-unverified'));
 await f.store.remoteLocal(f.projectId,'revoke-peer',{fingerprint:f.peers.peer.fingerprint});f.restart();
 await assert.rejects(f.call('departure-execute',{id:randomUUID(),planId:plan.id,baseVersion:plan.version}),/changed|blocked|consent/);
 assert.equal((await f.store.snapshot(f.projectId)).members.find(m=>m.principalId===f.peers.peer.principalId).status,'active');assert.equal((await f.store.revocationHistory(null,f.projectId)).length,0);
});
test('roster departure blocks actual queued work, accepts explicit cancellation, and revalidates before commit',async t=>{
 const f=await fixture(t,true),queue=f.departureServices.queue,id=randomUUID(),meta={id,projectId:f.projectId,recipientId:f.departing,name:'pending.txt',size:1,sha256:'a'.repeat(64)};
 await queue.create(f.projectId,{mode:'local',projectId:f.projectId},meta);
 const p=await f.prepare(),operation={id:randomUUID(),planId:p.id,baseVersion:p.version};
 const assessment=(await f.call('list')).departureReadiness[0];assert(assessment.blockers.includes('outstanding-queue'));await assert.rejects(f.call('departure-execute',operation),/blocked/);
 await queue.control(f.projectId,id,'cancel');await assert.rejects(f.call('departure-execute',operation),/consent|dependencies/);
 // Resolution is a real persisted queue cancellation. New approval is required for the new evidence.
 const fresh=await approvedRosterDeparture(f);f.failWrite();await assert.rejects(f.call('departure-execute',{id:randomUUID(),planId:fresh.id,baseVersion:fresh.version}),/atomic write failure/);
 assert.equal((await f.store.snapshot(f.projectId)).members.find(m=>m.principalId===f.departing).status,'active');
 const result=await f.call('departure-execute',{id:randomUUID(),planId:fresh.id,baseVersion:fresh.version});assert(result.records.find(r=>r.id===fresh.id).departureReceipt);
 await assert.rejects(queue.create(f.projectId,{mode:'local',projectId:f.projectId},{...meta,id:randomUUID()}),/membership/);
});

test('roster departure denies expired revoked cancelled cross-project and non-native execution',async t=>{
 for(const reason of ['expiry','revoked-approver','cancel','cross-project','remote']){
  const f=await fixture(t,true),p=await approvedRosterDeparture(f),operation={id:randomUUID(),planId:p.id,baseVersion:p.version};
  if(reason==='expiry')f.advance(300001);
  if(reason==='revoked-approver')await f.store.remoteLocal(f.projectId,'revoke-peer',{fingerprint:f.peers.attacker.fingerprint});
  if(reason==='cancel')await f.call('cancel',{id:randomUUID(),planId:p.id,baseVersion:p.version});
  if(reason==='remote')await assert.rejects(f.peers.attacker.query({action:'guardian-departure-execute',operation}));
  else await assert.rejects(f.call('departure-execute',operation,reason==='cross-project'?{projectId:f.otherId}:{}));
  assert.equal((await f.store.snapshot(f.projectId)).members.find(m=>m.principalId===f.departing).status,'active');assert.equal((await f.store.revocationHistory(null,f.projectId)).length,0);
 }
});
test('roster departure native IPC confirms actual removal and preserves unrelated project context',async t=>{
 const f=await fixture(t,true),p=await approvedRosterDeparture(f);let handler;const {installSecureContent}=await import('./secure-content-ipc.cjs');
 installSecureContent({ipcMain:{handle(_key,h){handler=h;}},trusted:e=>{if(!e.trusted)throw Error('Untrusted');},getStore:async()=>f.store,guardianStore:async()=>f.guardian()});
 const target={mode:'local',projectId:f.projectId},operation={id:randomUUID(),planId:p.id,baseVersion:p.version};
 await assert.rejects(handler({},f.projectId,'guardian-departure-execute',{target,operation}),/Untrusted/);
 const result=await handler({trusted:true},f.projectId,'guardian-departure-execute',{target,operation});assert.equal(result.records.find(r=>r.id===p.id).departureReceipt.id,operation.id);
 assert.equal((await f.store.snapshot(f.otherId)).revocationReceipts.length,0);
});
test('roster departure inventory readers fail closed for missing provenance and corrupt persisted service state',async t=>{
 const f=await fixture(t,true);await f.store.remoteLocal(f.projectId,'create-invitee',{displayName:'Legacy unverified record'});const id=(await f.store.snapshot(f.projectId)).directory.filter(p=>p.kind==='record').at(-1).id;
 await f.store.execute(f.projectId,{action:'add-project-member',principalId:id,role:'member'});
 const legacy=await f.prepare({departingId:id});assert((await f.call('list')).departureReadiness.find(r=>r.planId===legacy.id).blockers.includes('device-history-unverified'));
 const p=await approvedRosterDeparture(f);await fs.mkdir(path.join(f.root,'departure-content'),{recursive:true});await fs.writeFile(path.join(f.root,'departure-content','index.json'),'invalid');
 assert((await f.call('list')).departureReadiness.find(r=>r.planId===p.id).blockers.includes('authoritative-inventory-unavailable'));
 await assert.rejects(f.call('departure-execute',{id:randomUUID(),planId:p.id,baseVersion:p.version}),/corrupt|JSON|Unexpected|invalid/i);
 assert.equal((await f.store.snapshot(f.projectId)).members.find(m=>m.principalId===f.departing).status,'active');
});

async function preparedContentFence(t){
 const f=await fixture(t);await f.store.execute(f.projectId,{action:'change-project-member',principalId:f.peers.peer.principalId,role:'admin'});
 const id=randomUUID(),offer=(await f.store.hostMigration(null,f.projectId,'propose',{id,successorFingerprint:f.peers.peer.fingerprint})).records[0].offer;
 const proof=await f.peers.peer.store.hostMigration(null,f.peers.peer.id,'sign-acceptance',{offer});await f.store.hostMigration(null,f.projectId,'accept',{id,proof});return {...f,id,epoch:offer.statement.epoch};
}
test('content migration fence stops actual writes across restart and cancellation until explicit owner release',async t=>{
 const f=await preparedContentFence(t),{createSecureContentStore}=await import('./secure-content-store.mjs');const directory=path.join(f.root,'fenced-content');let content=createSecureContentStore(directory,f.store);
 const request={version:1,action:'content-create',projectId:f.projectId,id:randomUUID(),recipientId:f.peers.peer.principalId,name:'staged.txt',size:1,sha256:'a'.repeat(64)};
 await content.handle(null,request);const value={id:f.id,epoch:f.epoch},paused=await f.store.hostMigration(null,f.projectId,'pause-content',value);
 assert.equal(paused.contentFence.scope,'content-transfers-only');assert.equal(paused.contentFence.rollbackResistant,false);assert.equal(paused.cutoverAvailable,false);
 await assert.rejects(content.handle(null,{...request,id:randomUUID()}),/writes paused/);
 await assert.rejects(content.handle(f.peers.peer.fingerprint,{version:1,action:'content-receipt',projectId:f.projectId,id:request.id,delivery:'Delivered',sha256:request.sha256}),/writes paused/);
 assert.equal((await content.handle(null,{version:1,action:'content-list',projectId:f.projectId})).length,1);
 const restarted=reopenedCollaboration(f);content=createSecureContentStore(directory,restarted);await restarted.hostMigration(null,f.projectId,'cancel',{id:f.id});
 await assert.rejects(content.handle(null,{version:1,action:'content-cancel',projectId:f.projectId,id:request.id}),/writes paused/);
 assert.equal((await restarted.withContentAuthority(null,f.otherId,undefined,a=>a)).contentWriteFence,null);
 await assert.rejects(restarted.hostMigration(null,f.projectId,'propose',{id:randomUUID(),successorFingerprint:f.peers.peer.fingerprint}),/active/);
 await restarted.hostMigration(null,f.projectId,'release-content',value);assert.equal((await content.handle(null,{version:1,action:'content-cancel',projectId:f.projectId,id:request.id})).state,'cancelled');
 assert.equal((await restarted.hostMigration(null,f.projectId,'list')).contentFence,null);assert.equal((await restarted.migrationHistory(null,f.projectId)).filter(e=>e.action==='migration-content-fence').length,2);
 assert.deepEqual(await restarted.remoteStatus(),await f.store.remoteStatus());
});
test('content migration fence rejects wrong epochs replay cross-project actors and forged signed state',async t=>{
 const f=await preparedContentFence(t),value={id:f.id,epoch:f.epoch};
 await assert.rejects(f.store.hostMigration(null,f.projectId,'pause-content',{...value,epoch:f.epoch+1}),/epoch/);
 await assert.rejects(f.store.hostMigration(null,f.otherId,'pause-content',value),/transaction/);
 await assert.rejects(f.store.hostMigration(f.peers.peer.fingerprint,f.projectId,'pause-content',value),/owner|local/);
 await f.store.hostMigration(null,f.projectId,'pause-content',value);await assert.rejects(f.store.hostMigration(null,f.projectId,'pause-content',value),/replay/);
 await assert.rejects(f.store.hostMigration(null,f.projectId,'release-content',{...value,epoch:0}),/epoch/);
 const {validateMigrationState,migrationOperation}=await import('./host-migration.mjs'),data=JSON.parse(await fs.readFile(path.join(f.root,'host.json'),'utf8'));
 const forged=structuredClone(data);forged.hostMigrations.records[0].contentFences[0].statement.state='released';assert.throws(()=>validateMigrationState(forged));
 const later=data.hostMigrations.records[0].offer.statement.expiresAt+1;
 const expired=migrationOperation(data,[{id:f.projectId,name:'Project'},{id:f.otherId,name:'Other'}],f.protection,null,f.projectId,'list',{},later);
 assert.equal(expired.records[0].status,'expired');assert.equal(expired.contentFence.state,'paused');
});
test('content migration fence native approval is required and failure preserves unpaused state',async t=>{
 const f=await preparedContentFence(t),handlers=new Map();let approve=false,message;
 const {installRemoteCollaboration}=await import('./remote-ipc.cjs');installRemoteCollaboration({ipcMain:{handle:(k,h)=>handlers.set(k,h)},trusted:e=>{if(!e.trusted)throw Error('Untrusted');},getStore:async()=>f.store,getProjects:async()=>({projects:[{id:f.projectId,name:'Project'}]}),parent:()=>null,dialog:{showMessageBox:async(_p,o)=>{message=o.message;return{response:approve?1:0};}},contentDirectory:()=>path.join(f.root,'fence-ipc'),safeStorage:{isEncryptionAvailable:()=>false}});
 const call=()=>handlers.get('workspace:remote-collaboration')({trusted:true},f.projectId,'migration-pause-content',{id:f.id,epoch:f.epoch});
 await assert.rejects(call(),/cancelled/);assert.match(message,/Other services are not fenced/);assert.equal((await f.store.hostMigration(null,f.projectId,'list')).contentFence,null);
 approve=true;f.failWrite();await assert.rejects(call(),/atomic write failure/);assert.equal((await f.store.hostMigration(null,f.projectId,'list')).contentFence,null);
 assert.equal((await call()).contentFence.state,'paused');
});

test('roster departure requires every authoritative source and rejects work added after accepted consent',async t=>{
 const f=await fixture(t,true),p=await approvedRosterDeparture(f),{departureCoordinator,assessRosterDeparture}=await import('./guardian-departure.mjs'),{createHash}=await import('node:crypto');
 const coordinator=departureCoordinator({collaboration:f.store,...f.departureServices});
 await coordinator(f.projectId,(auth,evidence)=>{
  assert.equal(assessRosterDeparture(p,auth,evidence).eligible,true);
  for(const key of ['intentions','testing','content','queue']){
   const incomplete=structuredClone(evidence);delete incomplete.sources[key];incomplete.sourceDigest=createHash('sha256').update(JSON.stringify(incomplete.sources)).digest('hex');
   assert(assessRosterDeparture(p,auth,incomplete).blockers.includes('authoritative-inventory-unavailable'));
  }
 });
 await f.departureServices.queue.create(f.projectId,{mode:'local',projectId:f.projectId},{id:randomUUID(),projectId:f.projectId,recipientId:f.departing,name:'new-work.txt',size:1,sha256:'a'.repeat(64)});
 await assert.rejects(f.call('departure-execute',{id:randomUUID(),planId:p.id,baseVersion:p.version}),/blocked/);
 assert.equal((await f.store.snapshot(f.projectId)).members.find(m=>m.principalId===f.departing).status,'active');
});

test('roster departure binds changes to a peer delivery even after authorized host withdrawal',async t=>{
 const f=await fixture(t,true),content=f.departureServices.content,peer=f.peers.peer;
 const id=randomUUID(),q={version:1,projectId:f.projectId,id};
 await content.handle(null,{...q,action:'content-create',name:'pending.txt',size:1,sha256:'a'.repeat(64),recipientId:peer.principalId});
 const device=await f.prepare({departingId:peer.principalId,successorId:f.peers.attacker.principalId});
 const blockers=async()=>(await f.call('list')).departureReadiness.find(r=>r.planId===device.id).blockers;
 assert((await blockers()).includes('outstanding-content'));
 await assert.rejects(content.handle(f.peers.attacker.fingerprint,{...q,action:'content-cancel'}));
 await content.handle(null,{...q,action:'content-cancel'});
 const remaining=await blockers();assert(!remaining.includes('outstanding-content'));assert(remaining.includes('device-decommission-unverified'));
 const plan=await approvedRosterDeparture(f),op={id:randomUUID(),planId:plan.id,baseVersion:plan.version};
 const payload=path.join(f.root,'departure-content','objects',id+'.bin');
 await fs.writeFile(payload,'x');f.restart();
 await assert.rejects(f.call('departure-execute',op),/consent|dependencies/);
 assert((await blockers()).includes('outstanding-content'));
 assert.equal((await f.store.revocationHistory(null,f.projectId)).length,0);
 await content.handle(null,{...q,action:'content-cancel'});
 const fresh=await approvedRosterDeparture(f),retry={id:randomUUID(),planId:fresh.id,baseVersion:fresh.version};
 f.interruptReply();await assert.rejects(f.call('departure-execute',retry),/interrupted departure reply/);
 f.restart();const reply=await f.call('departure-execute',retry);
 assert.equal(reply.records.find(r=>r.id===fresh.id).departureReceipt.id,retry.id);
});

test('device-backed work and invitations retain authorized decisions across retries while device departure stays blocked',async t=>{
 const f=await fixture(t,true),peer=f.peers.peer,projectId=f.projectId,id=randomUUID();
 const q={version:1,action:'intent-mutate',projectId},store=f.departureServices.intentions;
 await store.handle(peer.fingerprint,{...q,operation:{id:randomUUID(),recordId:id,baseVersion:0,kind:'create',fields:{description:'Review',paths:['src'],modules:[],hours:1}}});
 const plan=await f.prepare({departingId:peer.principalId,successorId:f.peers.attacker.principalId});
 const blockers=async()=>(await f.call('list')).departureReadiness.find(r=>r.planId===plan.id).blockers;
 assert((await blockers()).includes('outstanding-intentions'));
 const cancel={...q,operation:{id:randomUUID(),recordId:id,baseVersion:1,kind:'cancel'}};
 await assert.rejects(store.handle(f.peers.attacker.fingerprint,cancel));
 await store.handle(peer.fingerprint,cancel);await store.handle(peer.fingerprint,cancel);
 const draft=(await f.store.execute(projectId,{action:'prepare-invitation-draft',recipientId:peer.principalId,role:'member',expiresAt:null})).invitationDrafts.at(-1);
 assert((await blockers()).includes('membership-responsibilities'));
 const revoke={action:'revoke-invitation-draft',invitationId:draft.id};
 await f.store.execute(projectId,revoke);await f.store.execute(projectId,revoke);f.restart();
 const remaining=await blockers();
 assert(!remaining.includes('outstanding-intentions'));assert(!remaining.includes('membership-responsibilities'));
 assert(remaining.includes('device-history-unverified'));
 const data=JSON.parse(await fs.readFile(path.join(f.root,'host.json'),'utf8'));
 assert.equal(data.invitationDrafts.find(r=>r.id===draft.id).revocation.actorId,f.owner);
});
test('standby graph and candidate pin verification use scoped mTLS across three installations',async t=>{
 const f=await fixture(t),source=f.store,successor=f.peers.peer,observer=f.peers.attacker,project=f.projectId;
 const ctx=(await source.execute(project,{action:'create-context',name:'Migration room',purpose:'Scoped planning'})).contexts[0];
 const invitation=(await source.execute(project,{action:'prepare-invitation-draft',recipientId:successor.principalId,contextId:ctx.id,role:'member',expiresAt:null})).invitationDrafts.at(-1);
 await source.remoteLocal(project,'offer',{invitationId:invitation.id});
 await source.remoteRequest(successor.fingerprint,{version:1,action:'accept',invitationId:invitation.id});
 await source.execute(project,{action:'change-project-member',principalId:successor.principalId,role:'admin'});
 await source.execute(project,{action:'change-context-member',contextId:ctx.id,principalId:successor.principalId,role:'admin'});
 await successor.store.remoteLocal(successor.id,'create-invitee',{displayName:'Probe peer'});
 const principalId=(await successor.store.snapshot(successor.id)).directory.filter(p=>p.kind==='record').at(-1).id;
 await successor.store.remoteLocal(successor.id,'trust-peer',{principalId,certificate:observer.certificate,fingerprint:observer.fingerprint});
 const id=randomUUID(),offer=(await source.hostMigration(null,project,'propose',{id,successorFingerprint:successor.fingerprint})).records[0].offer;
 const proof=await successor.store.hostMigration(null,successor.id,'sign-acceptance',{offer});
 await source.hostMigration(null,project,'accept',{id,proof});
 const receipt=await observer.store.hostMigration(null,observer.id,'peer-preauthorize',{offer,acceptance:proof});
 await source.hostMigration(null,project,'record-peer',{receipt});
 const hostNet=createRemoteTransport(source),successorNet=createRemoteTransport(successor.store),peerNet=createRemoteTransport(observer.store);
 t.after(async()=>{await Promise.all([hostNet.stop(),successorNet.stop(),peerNet.stop()]);});
 const host='127.0.0.1',endpoints={host,port:(await hostNet.start()).port,successorHost:host,successorPort:(await successorNet.start()).port};
 const stage=()=>successor.store.verifyMigration(successor.id,id,'stage-graph',successorNet,endpoints);
 await assert.rejects(stage());
 await source.hostMigration(null,project,'pause-authority',{id,epoch:offer.statement.epoch,baseSequence:0});
 await assert.rejects(source.execute(project,{action:'edit-context',contextId:ctx.id,name:'stale write',purpose:''}),/paused/);
 for(const entry of ['withContentAuthority','withGuardianAuthority','withInventoryAuthority','withTestingGuestIdentity']){
  await assert.rejects(source[entry](null,project,undefined,()=>assert.fail('fenced callback ran')),/paused/);
 }
 await assert.rejects(source.withProjectAdministration(project,()=>assert.fail()),/paused/);
 await assert.rejects(source.hostMigration(null,project,'release-authority',{id,epoch:offer.statement.epoch,baseSequence:0}),/sequence/);
 await source.withProjectAdministration(f.otherId,a=>assert.equal(a.project.id,f.otherId));
 const handlers=new Map();let consent=false;
 const {installRemoteCollaboration}=await import('./remote-ipc.cjs');
 installRemoteCollaboration({ipcMain:{handle:(key,fn)=>handlers.set(key,fn)},trusted:e=>{if(!e.trusted)throw Error('Untrusted');},getStore:async()=>successor.store,getProjects:async()=>({projects:[{id:successor.id,name:'Successor'}]}),parent:()=>null,dialog:{showMessageBox:async()=>({response:consent?1:0})},contentDirectory:()=>path.join(f.root,'successor-ipc'),safeStorage:{isEncryptionAvailable:()=>false}});
 const bridge={run:(pid,action,value)=>handlers.get('workspace:remote-collaboration')({trusted:true},pid,action,value)};
 const {runMigrationStage}=await import('../../packages/core/migration-ipc.mjs');
 const install=()=>runMigrationStage(bridge,successor.id,'stage-graph',{id,host,port:endpoints.port});
 await assert.rejects(install(),/cancelled/);consent=true;
 const installed=await install();assert.equal(installed.receipt.destinationId,successor.id);await source.hostMigration(null,project,'record-standby',{proof:installed});assert.deepEqual(await stage(),installed);
 const saved=JSON.parse(await fs.readFile(path.join(f.root,'peer.json'),'utf8')).hostMigrationAcceptances[0].standby;
 assert(saved.package.graph.contexts.some(c=>c.id===ctx.id));assert(saved.package.graph.contextMembers.some(m=>m.contextId===ctx.id&&m.principalId===successor.principalId&&m.role==='admin'));
 const corrupt=JSON.parse(await fs.readFile(path.join(f.root,'peer.json'),'utf8'));
 corrupt.hostMigrationAcceptances[0].standby.package.graph.projectMembers[0].role='guest';
 const {validateMigrationState}=await import('./host-migration.mjs');assert.throws(()=>validateMigrationState(corrupt),/signature/);
 assert(!JSON.stringify(saved).includes('sealedKey'));assert(!(await successor.store.snapshot(successor.id)).contexts.some(c=>c.id===ctx.id));
 await assert.rejects(peerNet.query(offer.statement.oldFingerprint,host,endpoints.port,{version:1,action:'migration-fetch-graph',offer,nonce:randomUUID()}));
 const acknowledged=await observer.store.verifyMigration(observer.id,id,'verify-pin',peerNet,endpoints);
 f.failWrite();await assert.rejects(source.hostMigration(null,project,'record-pin-ack',{ack:acknowledged}),/atomic write/);
 assert.equal((await reopenedCollaboration(f).hostMigration(null,project,'list')).peerReadiness[0].peers[0].state,'preauthorized');
 const result=await source.hostMigration(null,project,'record-pin-ack',{ack:acknowledged});
 assert.equal(result.peerReadiness[0].peers[0].state,'acknowledged');assert.equal(result.cutoverAvailable,false);
 await assert.rejects(observer.store.remotePeer(successor.fingerprint));
 await assert.rejects(source.hostMigration(null,project,'record-pin-ack',{ack:acknowledged}),/replay/);
 await assert.rejects(observer.store.verifyMigration(observer.id,id,'verify-pin',peerNet,endpoints),/acknowledged/);
 await source.remoteLocal(project,'revoke-peer',{fingerprint:observer.fingerprint});
 await assert.rejects(source.hostMigration(null,project,'record-pin-ack',{ack:acknowledged}));
 assert.equal((await source.hostMigration(null,project,'list')).peerReadiness[0].peers[0].state,'revoked');
 const stop={id,epoch:offer.statement.epoch};
 const cancelled=await observer.store.hostMigration(null,observer.id,'cancel-participation',stop);
 assert.equal(cancelled.candidatePins[0].state,'cancelled');assert.deepEqual((await observer.store.hostMigration(null,observer.id,'cancel-participation',stop)).participantCancellations,[id]);
 await assert.rejects(stage());
 const restarted=reopenedCollaboration(f);
 await assert.rejects(restarted.withGuardianAuthority(null,project,undefined,()=>true),/paused/);
 await restarted.hostMigration(null,project,'release-authority',{id,epoch:offer.statement.epoch,baseSequence:1});
 await restarted.execute(project,{action:'edit-context',contextId:ctx.id,name:'resumed',purpose:''});
});
test('application staging verifies fenced payloads and journals and recovers a failed successor write over mTLS',async t=>{
 const x=await migrationInstallationFixture(t,async f=>{
  const approvalRevision=(await f.store.snapshot(f.projectId)).authorityRevision;
  await f.store.browserMembership(f.projectId,{fingerprint:'a'.repeat(64),name:'Offline browser',approvalRevision},'accept');
 }),{f,id,offer}=x,project=f.projectId;
 const {createSecureContentStore}=await import('./secure-content-store.mjs'),{createIntentionStore}=await import('./intention-store.mjs');
 const {createContractStore}=await import('./contract-store.mjs'),{createEnvironmentStore}=await import('./environment-store.mjs'),{createTestingLabStore}=await import('./testing-lab-store.mjs');
 const services={content:createSecureContentStore(path.join(f.root,'payloads'),f.store),intentions:createIntentionStore(path.join(f.root,'work.json'),f.store),
  contracts:createContractStore(path.join(f.root,'contracts.json'),f.store),environments:createEnvironmentStore(path.join(f.root,'env.json'),f.store,{protection:f.protection}),
  testing:createTestingLabStore(path.join(f.root,'lab.json'),f.store,{protection:f.protection})};
 const bytes=Buffer.from('staged release notes'),file=randomUUID(),{createHash}=await import('node:crypto');
 const content=(action,values={})=>services.content.handle(null,{version:1,action,projectId:project,id:file,...values});
 await content('content-create',{name:'notes.txt',recipientId:f.peers.peer.principalId,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
 await content('content-chunk',{index:0,data:bytes.toString('base64')});
 const workId=randomUUID(),operation={id:randomUUID(),recordId:workId,baseVersion:0,kind:'create',fields:{description:'Check release notes',paths:['notes.txt'],modules:[],hours:2}};
 await services.intentions.handle(null,{version:1,action:'intent-mutate',projectId:project,operation});
 const lab=await services.testing.handle(null,{version:1,action:'testing-read',projectId:project});
 await services.testing.handle(null,{version:1,action:'testing-mutate',projectId:project,operation:{id:randomUUID(),recordId:randomUUID(),baseVersion:0,kind:'create',authorityRevision:lab.authorityRevision,value:{kind:'case'},fields:{title:'Read notes',steps:['Read']}}});
 const sourceNet=createRemoteTransport(f.store,...Array(10), (fp,q)=>f.store.migrationApplication(fp,q,services));
 const client=createRemoteTransport(x.successor);t.after(async()=>{await sourceNet.stop();await client.stop();});
 const endpoint={host:'127.0.0.1',port:(await sourceNet.start()).port},stage=kind=>x.successor.verifyMigration(x.destination.id,id,kind,client,endpoint);
 const fence=(kind,baseSequence)=>f.store.hostMigration(null,project,kind,{id,epoch:offer.statement.epoch,baseSequence});
 await fence('pause-authority',0);await stage('stage-graph');await assert.rejects(stage('stage-application'));
 await fence('release-authority',1);await content('content-complete');await fence('pause-authority',2);
 const q={version:1,action:'migration-fetch-application',offer,nonce:randomUUID()};
 await assert.rejects(f.store.migrationApplication(f.peers.attacker.fingerprint,q,services));
 const disk=()=>fs.readFile(path.join(f.root,'peer.json'),'utf8').then(JSON.parse);
 x.failReceipt();await assert.rejects(stage('stage-application'),/Injected lost/);x.restart();
 assert.equal((await disk()).hostMigrationAcceptances[0].application,undefined);
 const proof=await stage('stage-application');x.restart();assert.deepEqual(await stage('stage-application'),proof);
 const entry=(await disk()).hostMigrationAcceptances[0],pkg=JSON.parse(f.protection.open(entry.application.sealed));
 assert.equal(pkg.parts.content[0].data,bytes.toString('base64'));assert.equal(pkg.parts.intentions.scopes[0].operations[0].id,operation.id);
 assert.equal(pkg.parts.browserGrants[0].fingerprint,'a'.repeat(64));assert.equal((await disk()).browserGrants,undefined);
 assert(pkg.parts.nativePins.some(p=>p.fingerprint===offer.statement.newFingerprint));assert(pkg.parts.invitations.some(i=>i.targetFingerprint===offer.statement.newFingerprint));
 assert.equal(pkg.parts.testing[0].records[0].fields.title,'Read notes');assert.equal(pkg.manifest.deviceAuthority,'blocked-unverified');
 const {inspectApplication}=await import('./migration-application.mjs');
 await assert.rejects(inspectApplication(pkg,entry,randomUUID()),/replay/);
 const {signMigrationValue}=await import('./host-migration.mjs'),key=(await f.store.remoteCredentials()).key;
 const resign=sample=>{
  const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
  for(const k of Object.keys(sample.parts))sample.manifest.components[k]=digest(sample.parts[k]);
  sample.signature=signMigrationValue('application-manifest',[sample.manifest,sample.nonce],key);
 };
 const secret=structuredClone(pkg);secret.parts.intentions.scopes[0].records[0].description='password=example-test-value';resign(secret);
 await assert.rejects(inspectApplication(secret,entry,pkg.nonce),/Secret-like/);
 const orphan=structuredClone(pkg);orphan.parts.intentions.scopes[0].operations[0].actor=randomUUID();resign(orphan);
 await assert.rejects(inspectApplication(orphan,entry,pkg.nonce),/principal/);
 const changed=structuredClone(pkg);changed.parts.content[0].data='';await assert.rejects(inspectApplication(changed,entry,pkg.nonce),/manifest/);
 const missing=structuredClone(pkg);delete missing.parts.intentions;await assert.rejects(inspectApplication(missing,entry,pkg.nonce));
 await fence('release-authority',3);await services.intentions.handle(null,{version:1,action:'intent-mutate',projectId:project,operation:{id:randomUUID(),recordId:workId,baseVersion:1,kind:'resolve'}});
 await fence('pause-authority',4);await assert.rejects(stage('stage-application'),/rebound/);
 await f.store.hostMigration(null,project,'cancel',{id});await assert.rejects(stage('stage-application'));
 assert.equal((await x.successor.snapshot(x.destination.id)).members.length,1);
});
test('streamed successor staging resumes verified encrypted slots, rejects rebound chunks and incomplete manifests',async t=>{
 const x=await migrationInstallationFixture(t),{f,id,offer}=x,project=f.projectId;
 const {createSecureContentStore}=await import('./secure-content-store.mjs'),{createIntentionStore}=await import('./intention-store.mjs');
 const {createContractStore}=await import('./contract-store.mjs'),{createEnvironmentStore}=await import('./environment-store.mjs'),{createTestingLabStore}=await import('./testing-lab-store.mjs'),{createPulseStore}=await import('./pulse-store.mjs');
 const {CONTENT_CHUNK}=await import('../../packages/transfer/secure-content.mjs'),{createHash}=await import('node:crypto');
 const content=createSecureContentStore(path.join(f.root,'payloads'),f.store),opts={protection:f.protection};
 const services={content,intentions:createIntentionStore(path.join(f.root,'work.json'),f.store),contracts:createContractStore(path.join(f.root,'contracts.json'),f.store),
  environments:createEnvironmentStore(path.join(f.root,'env.json'),f.store,opts),testing:createTestingLabStore(path.join(f.root,'lab.json'),f.store,opts)};
 const fid=randomUUID(),bytes=Buffer.alloc(2*CONTENT_CHUNK+7,65),q={version:1,projectId:project,id:fid};
 const upload=(action,extra)=>content.handle(null,{...q,action,...extra});
 await upload('content-create',{name:'release.txt',recipientId:f.peers.peer.principalId,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
 for(let index=0;index<3;index++)await upload('content-chunk',{index,data:bytes.subarray(index*CONTENT_CHUNK,(index+1)*CONTENT_CHUNK).toString('base64')});
 await upload('content-complete');
 services.pulse=createPulseStore(path.join(f.root,'pulse.json'),f.store,{...opts,collect:async()=>({intentions:[],contracts:[],environments:[],transfers:await content.handle(null,{version:1,projectId:project,action:'content-list'})})});
 await services.pulse.handle(null,{action:'pulse-sync',version:1,projectId:project,since:0});
 // Import a persisted v1 intention journal through the production store loader.
 const workFile=path.join(f.root,'work.json');
 await services.intentions.handle(null,{version:1,action:'intent-mutate',projectId:project,operation:{id:randomUUID(),recordId:randomUUID(),kind:'create',baseVersion:0,fields:{description:'Project release',paths:['notes.txt'],modules:[],hours:1}}});
 const journal=JSON.parse(await fs.readFile(workFile,'utf8')),group=journal.scopes[0],template=group.records[0];
 group.records=Array.from({length:100},(_,i)=>({...template,id:randomUUID(),revision:i+1,modules:Array.from({length:20},(_,n)=>('module'+n).padEnd(79,'m')),description:'release '.repeat(120),paths:Array.from({length:20},(_,n)=>('file'+n).padEnd(179,'x')),notes:Array.from({length:12},()=>({kind:'coordinate',participantId:f.owner,displayName:'Host',text:'n'.repeat(390),at:template.createdAt}))}));
 group.revision=100;group.operations=Array.from({length:4400},(_,i)=>({id:randomUUID(),actor:f.owner,recordId:group.records[i%100].id,hash:'a'.repeat(64)}));journal.scopes=[group];await fs.writeFile(workFile,JSON.stringify(journal));
 const source=createRemoteTransport(f.store,...Array(10),(fp,r)=>f.store.migrationApplication(fp,r,services)),peer=createRemoteTransport(x.successor);
 t.after(async()=>{await source.stop();await peer.stop();});
 const endpoint={host:'127.0.0.1',port:(await source.start()).port};
 const requests=[];let mode='interrupt',captured,first;
 const network={query:async(...args)=>{
  const r=args.at(-1),reply=await peer.query(...args);
  if(r.action==='migration-fetch-application')captured=reply;
  if(r.action==='migration-fetch-chunk'){
   requests.push(r.slot.index);if(r.slot.index===0)first=reply;
   if(r.slot.index===1&&mode==='interrupt')throw Error('Lost connection');
   if(r.slot.index===1&&mode==='duplicate')return first;
   if(r.slot.index===1&&mode==='corrupt')return {...reply,data:'AA=='};
  }
  return reply;
 }};
 const stage=()=>x.successor.verifyMigration(x.destination.id,id,'stage-application',network,endpoint);
 await f.store.hostMigration(null,project,'pause-authority',{id,epoch:offer.statement.epoch,baseSequence:0});
 await x.successor.verifyMigration(x.destination.id,id,'stage-graph',network,endpoint);
 await assert.rejects(stage(),/Lost connection/);assert.deepEqual(requests,[0,1]);x.restart();
 const disk=()=>fs.readFile(path.join(f.root,'peer.json'),'utf8').then(JSON.parse);
 const entry=(await disk()).hostMigrationAcceptances[0];assert(!entry.application);
 for(const [fault,pattern] of [['duplicate',/binding/],['corrupt',/integrity/]]){
  mode=fault;requests.length=0;await assert.rejects(stage(),pattern);assert.deepEqual(requests,[1]);
 }
 mode='ok';requests.length=0;const proof=await stage();assert.deepEqual(requests,[1,2]);assert(captured.pages.size>1900000);const installed=JSON.parse(f.protection.open((await disk()).hostMigrationAcceptances[0].application.sealed));assert.equal(installed.parts.pulse.scopes[0].records[0].refs[0],fid);
 assert(!JSON.stringify(captured).includes(bytes.subarray(0,1000).toString('base64')));
 const {inspectApplication}=await import('./migration-application.mjs'),bad=structuredClone(installed);
 bad.parts.content[0].chunks.pop();await assert.rejects(inspectApplication(bad,entry,bad.nonce),/manifest/);
 requests.length=0;x.restart();assert.deepEqual(await stage(),proof);assert.deepEqual(requests,[]);
 const folder=path.join(f.root,'peer.json.standby',id,proof.receipt.manifestDigest),slot=path.join(folder,fid+'-1.json');
 await fs.copyFile(path.join(folder,fid+'-0.json'),slot);await assert.rejects(stage(),/binding/);
});
test('streamed migration scanner catches credentials split at an OmniDrop boundary',async()=>{
 const {streamingScanner}=await import('./migration-chunks.mjs'),scan=streamingScanner('notes.txt');
 await scan(Buffer.from('example API_'),false);await assert.rejects(scan(Buffer.from('KEY = sensitive'),true),/credential/);
});

test('migration fence serializes reopened registry handles with in-flight authority and survives stale release',async t=>{
 const f=await preparedContentFence(t),other=reopenedCollaboration(f);
 let entered,finish;
 const started=new Promise(resolve=>{entered=resolve;});
 const gate=new Promise(resolve=>{finish=resolve;});
 const order=[];
 const operation=f.store.withProjectAdministration(f.projectId,async()=>{entered();await gate;order.push('finished');});
 await started;
 const value={id:f.id,epoch:f.epoch,baseSequence:0};
 const pause=other.hostMigration(null,f.projectId,'pause-authority',value).then(()=>order.push('paused'));
 const late=f.store.withProjectAdministration(f.projectId,()=>order.push('stale access'));
 const denied=assert.rejects(late,/paused/);
 finish();await Promise.all([operation,pause,denied]);assert.deepEqual(order,['finished','paused']);
 const restarted=reopenedCollaboration(f);
 await assert.rejects(restarted.hostMigration(null,f.projectId,'release-authority',value),/sequence/);
 await assert.rejects(restarted.withProjectAdministration(f.projectId,()=>assert.fail()),/paused/);
 await restarted.hostMigration(null,f.projectId,'release-authority',{...value,baseSequence:1});
 assert.equal(await other.withProjectAdministration(f.projectId,()=>true),true);
});

test('final migration pin ticket requires fresh source signature and exact peer binding',async()=>{
 const {signMigrationValue,verifyPinTicket}=await import('./host-migration.mjs');
 const {createHash}=await import('node:crypto');
 const offer={oldCertificate:testCredentials.host.certificate,statement:{expiresAt:Date.now()+60000}};
 const nonce=randomUUID(),peerFingerprint=readCertificate(testCredentials.peer.certificate).fingerprint;
 const body={offerDigest:createHash('sha256').update(JSON.stringify(offer)).digest('hex'),peerFingerprint,nonce,expiresAt:Date.now()+30000};
 const ticket=b=>({body:b,signature:signMigrationValue('pin-ticket',b,testCredentials.host.key)});
 verifyPinTicket(ticket(body),offer,peerFingerprint,nonce);
 assert.throws(()=>verifyPinTicket({...ticket(body),signature:signMigrationValue('pin-ticket',body,testCredentials.peer.key)},offer,peerFingerprint,nonce));
 assert.throws(()=>verifyPinTicket(ticket({...body,expiresAt:Date.now()-1}),offer,peerFingerprint,nonce));
 assert.throws(()=>verifyPinTicket(ticket(body),offer,'0'.repeat(64),nonce));
});
