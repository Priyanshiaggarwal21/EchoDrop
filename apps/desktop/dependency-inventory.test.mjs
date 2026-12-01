import test from 'node:test';
import {createTestCredentials} from './test-credentials.mjs';
const credentials=new Map();
const testIdentity=name=>{if(!credentials.has(name))credentials.set(name,createTestCredentials('EchoDrop TEST ONLY '+name));return credentials.get(name);};
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID,createHash,webcrypto} from 'node:crypto';
import {createDevicePairing} from './device-pairing.mjs';
import {createBrowserEnrollment} from './browser-enrollment.mjs';
import {guardianSourceRevision} from './guardian-authority.mjs';
import {reconcileEnrollments} from './inventory-lifecycle.mjs';
import {SETTLEMENT_POLICY,settlementState} from '../../packages/core/dependency-settlement.mjs';
import {createCollaborationStore} from './collaboration-store.mjs';
import {createRemoteTransport} from './remote-transport.mjs';
import {readCertificate} from './remote-identity.mjs';
import {createSecureContentStore} from './secure-content-store.mjs';
import {createContentReceiver} from './secure-content-receiver.mjs';
import {createDeliveryQueue} from './delivery-queue.mjs';
import {saveVerifiedCopy} from './verified-save.mjs';
import {createDependencyInventory,publishDependencyInventory} from './dependency-inventory.mjs';
import {validateInventoryReport,validateInventoryView,INVENTORY_TTL} from '../../packages/core/dependency-inventory.mjs';
import {createGuardianStore} from './guardian-store.mjs';
import {validateGuardianReply} from '../../packages/core/guardian.mjs';

async function fixture(t,{grant=true}={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'echodrop-inventory-')),endpoints=[],seals=new Map();let offset=0;
 t.after(async()=>{for(const e of endpoints)await e.transport.stop();assert.equal(path.dirname(root),os.tmpdir());assert(path.basename(root).startsWith('echodrop-inventory-'));await fs.rm(root,{recursive:true,force:true});});
 const protection={seal(value){const id=randomUUID();seals.set(id,value);return id;},open(id){if(!seals.has(id))throw Error('Protected state unavailable');return seals.get(id);}};
 async function endpoint(name){const projectId=randomUUID(),otherId=randomUUID(),store=createCollaborationStore(path.join(root,name+'.json'),async()=>({projects:[{id:projectId,name:'PRIVATE'},{id:otherId,name:'OTHER'}]}),undefined,protection);await store.snapshot(projectId);await store.snapshot(otherId);
  const {certificate,key}=await testIdentity(name);await store.remoteLocal(projectId,'import-identity',{certificate,key});
  const content=createSecureContentStore(path.join(root,name+'-content'),store),item={store,projectId,otherId,certificate,fingerprint:readCertificate(certificate).fingerprint,content,transport:null};endpoints.push(item);return item;
 }
 const host=await endpoint('host'),peer=await endpoint('peer');
 async function trust(a,b){await a.store.remoteLocal(a.projectId,'create-invitee',{displayName:'PRIVATE DEVICE'});const person=(await a.store.snapshot(a.projectId)).directory.filter(p=>p.kind==='record').at(-1);await a.store.remoteLocal(a.projectId,'trust-peer',{certificate:b.certificate,fingerprint:b.fingerprint,principalId:person.id});return person.id;}
 const principalId=await trust(host,peer);await trust(peer,host);
 const nativeFile=path.join(root,'native.json'),browserFile=path.join(root,'browser.json');
 const makeNative=()=>createDevicePairing(nativeFile,host.store,{protection,now:()=>Date.now()+offset});
 const makeBrowser=()=>createBrowserEnrollment(browserFile,{protection,now:()=>Date.now()+offset,origin:()=> 'https://browser.example.test',authorize:projectId=>host.store.withGuardianAuthority(null,projectId,undefined,a=>{if(!a.canPlan)throw Error('denied');return guardianSourceRevision(a);})});
 let native=makeNative(),browser=makeBrowser();
 const withLifecycleEvidence=(scope,operation)=>native.withInventoryEvidence(scope,n=>browser.withInventoryEvidence(scope,b=>operation([...n,...b])));
 const file=path.join(root,'inventory.json'),make=()=>createDependencyInventory(file,host.store,{protection,now:()=>Date.now()+offset,withLifecycleEvidence,inspectDependency:host.content.inspectDependency});let inventory=make(),hostError;
 host.transport=createRemoteTransport(host.store,host.content.handle,undefined,undefined,undefined,undefined,(fp,q)=>native.handle(fp,q),undefined,undefined,async(fp,q)=>{hostError=undefined;try{return await inventory.handle(fp,q);}catch(error){hostError=error;throw error;}});peer.transport=createRemoteTransport(peer.store);
 const {port}=await host.transport.start(),target={mode:'remote',fingerprint:host.fingerprint,host:'127.0.0.1',port,projectId:host.projectId};
 const query=(t,q)=>peer.transport.query(t.fingerprint,t.host,t.port,q);
 async function offer(contextId){const r=await host.store.execute(host.projectId,{action:'prepare-invitation-draft',recipientId:principalId,role:'member',expiresAt:null,...(contextId?{contextId}:{})}),draft=r.invitationDrafts.at(-1);await host.store.remoteLocal(host.projectId,'offer',{invitationId:draft.id});await query(target,{version:1,action:'accept',invitationId:draft.id});}
 if(grant)await offer();
 const queueDir=path.join(root,'queue'),receiveDir=path.join(root,'received');const queue=createDeliveryQueue(queueDir,{protection,authorize:id=>peer.store.snapshot(id),execute:async()=>{throw Error('Offline');}}),receiver=createContentReceiver(receiveDir,protection);
 const publish=(scope=target,overrides={})=>publishDependencyInventory({localProjectId:peer.projectId,target:scope,collaboration:peer.store,query,queue,receiver,...overrides}).catch(error=>{throw hostError??error;});
 const list=(scope=target)=>inventory.list(null,scope);
 const begin=(scope=target)=>query(scope,{version:1,action:'inventory-begin',projectId:scope.projectId,...(scope.contextId?{contextId:scope.contextId}:{})});
 const submit=r=>query(target,{version:1,action:'inventory-submit',projectId:r.projectId,...(r.contextId?{contextId:r.contextId}:{}),report:r});
 const pending=async(scope=target)=>{const id=randomUUID(),bytes=Buffer.from('private bytes');await queue.create(peer.projectId,scope,{id,projectId:scope.projectId,...(scope.contextId?{contextId:scope.contextId}:{}),recipientId:randomUUID(),name:'PRIVATE-FILE.txt',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});return id;};
 return{root,host,peer,principalId,protection,target,file,browserFile,queue,queueDir,receiver,receiveDir,query,offer,publish,list,begin,submit,pending,endpoint,trust,get inventory(){return inventory;},get native(){return native;},get browser(){return browser;},restart(){native=makeNative();browser=makeBrowser();inventory=make();},advance(ms){offset=ms;}};
}

test('real pinned TLS exchanges source-bound queue evidence across independent project registries',async t=>{
 const f=await fixture(t),id=await f.pending(),other=await f.pending({...f.target,projectId:f.host.otherId});
 const result=await f.publish();assert.equal(result.accepted,true);assert.equal(result.report.sourcePrincipalId,f.principalId);assert.equal(result.report.sourceFingerprint,f.peer.fingerprint);assert.equal(result.report.hostFingerprint,f.host.fingerprint);assert(result.report.facts.some(x=>x.id===id&&x.state==='pending'));assert(!result.report.facts.some(x=>x.id===other));
 const view=validateInventoryView(await f.list(),f.target);assert.equal(view.devices[0].status,'BLOCKED');assert.equal(view.complete,false);assert(view.unsupported.includes('device-enumeration'));
 assert(!/PRIVATE|private bytes|127\.0\.0\.1|\.txt|credential|localRoot/.test(JSON.stringify(view)));assert(!(await fs.readFile(f.file,'utf8')).includes(id));
});

test('actual receive manifest and interrupted verified save become scoped blockers without destination disclosure',async t=>{
 const f=await fixture(t),id=randomUUID(),bytes=Buffer.from('payload'),meta={id,name:'PRIVATE.bin',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),recipientId:f.principalId};
 const call=q=>f.host.content.handle(null,{version:1,projectId:f.host.projectId,...q});
 await call({action:'content-create',...meta});await call({action:'content-chunk',id,index:0,data:bytes.toString('base64')});await call({action:'content-complete',id});
 const beforeReceive=(await f.publish()).report;assert(beforeReceive.facts.some(x=>x.id===id&&x.state==='inbound-pending'));
 const execute=q=>f.query(f.target,{version:1,projectId:f.host.projectId,...q});await f.receiver.start(f.target,{id},execute);
 const metadata=await execute({action:'content-status',id}),receiptFile=path.join(f.receiveDir,f.host.fingerprint.replaceAll(':',''),id+'.applied.json');let calls=0;
 await assert.rejects(saveVerifiedCopy({metadata,source:path.join(f.root,'unused-source'),receiptFile,protection:f.protection,chooseDirectory:async()=>f.root,checkSpace:async()=>{},authorize:async()=>{if(++calls>1)throw Error('Interrupted save');}}),/Interrupted/);
 const result=await f.publish();assert(result.report.facts.some(x=>x.id===id&&x.state==='download-incomplete'));assert(result.report.facts.some(x=>x.id===id&&x.state==='save-incomplete'));assert(!JSON.stringify(result).includes(f.root));
 const filesBefore=await fs.readdir(f.root);await f.publish();assert.deepEqual(await fs.readdir(f.root),filesBefore);
 await fs.writeFile(receiptFile,'corrupt');const partial=(await f.publish()).report;assert.equal(partial.categories.find(c=>c.category==='save-receipts').status,'UNKNOWN');assert(!partial.facts.some(x=>x.category==='save-receipts'));
});

test('trusted certificates alone do not authorize inventory; member inspection and cross-scope publication denied',async t=>{
 const f=await fixture(t,{grant:false});await assert.rejects(f.publish());await f.offer();
 await assert.rejects(f.query(f.target,{version:1,action:'inventory-list',projectId:f.host.projectId}));await assert.rejects(f.begin({...f.target,projectId:f.host.otherId}));await assert.rejects(f.begin({...f.target,contextId:randomUUID()}));
 const context=(await f.host.store.execute(f.host.projectId,{action:'create-context',name:'Protected',purpose:''})).contexts[0].id;await assert.rejects(f.begin({...f.target,contextId:context}));await f.offer(context);
 const projectId=await f.pending(),contextId=await f.pending({...f.target,contextId:context});const scoped=await f.publish({...f.target,contextId:context});assert(scoped.report.facts.some(x=>x.id===contextId));assert(!scoped.report.facts.some(x=>x.id===projectId));assert.equal((await f.list()).devices[0].status,'MISSING');
});

test('single-use nonce, malformed data, identity/scope mismatch and forged completeness are rejected',async t=>{
 const f=await fixture(t),r=(await f.publish()).report;await assert.rejects(f.submit(r));const c=await f.begin(),base={...r,nonce:c.nonce,authorityRevision:c.authorityRevision,generatedAt:new Date().toISOString()};
 for(const change of [{complete:true},{sourcePrincipalId:randomUUID()},{sourceFingerprint:f.host.fingerprint},{projectId:f.host.otherId},{authorityRevision:'0'.repeat(64)},{facts:[{category:'outbound-queue',id:randomUUID(),state:'all-clear'}]},{counts:{pending:0}},{facts:Array(201).fill({category:'outbound-queue',id:randomUUID(),state:'pending'})}])await assert.rejects(f.submit({...base,...change}));
 await f.submit(base);await assert.rejects(f.submit(base));assert.throws(()=>validateInventoryReport({...base,facts:[{category:'outbound-queue',id:randomUUID(),state:'pending',path:'SECRET'}]}));
});

test('membership and certificate revocation invalidate pending challenges and withhold old reports',async t=>{
 const f=await fixture(t),r=(await f.publish()).report,c=await f.begin();await f.host.store.execute(f.host.projectId,{action:'change-project-member',principalId:f.principalId,role:'admin'});
 await assert.rejects(f.submit({...r,nonce:c.nonce}));assert.equal((await f.list()).devices[0].status,'STALE');await f.publish();
 await f.host.store.remoteLocal(f.host.projectId,'revoke-peer',{fingerprint:f.peer.fingerprint});const d=(await f.list()).devices[0];assert.equal(d.status,'REVOKED');assert(!d.report);await assert.rejects(f.publish());
});

test('freshness and missing reports stay unknown; expired challenges and old generation times rejected',async t=>{
 const f=await fixture(t);assert.equal((await f.list()).devices[0].status,'MISSING');const r=(await f.publish()).report;f.advance(INVENTORY_TTL+1);assert.equal((await f.list()).devices[0].status,'STALE');f.advance(0);
 let c=await f.begin();await assert.rejects(f.submit({...r,nonce:c.nonce,generatedAt:new Date(Date.now()-60000).toISOString()}));await assert.rejects(f.submit({...r,nonce:c.nonce,generatedAt:new Date(Date.now()+60000).toISOString()}));f.advance(120001);await assert.rejects(f.submit({...r,nonce:c.nonce}));
});

test('restart restores evidence and consumed nonces; corruption is preserved and fails closed',async t=>{
 const f=await fixture(t),r=(await f.publish()).report;f.restart();assert.equal((await f.list()).devices[0].report.nonce,r.nonce);await assert.rejects(f.submit(r));
 const c=await f.begin();f.restart();await f.submit({...r,nonce:c.nonce,generatedAt:new Date().toISOString()});await fs.writeFile(f.file,'partial write');await assert.rejects(f.list(),/corrupt/);assert.equal(await fs.readFile(f.file,'utf8'),'partial write');await assert.rejects(f.publish());
});

test('corrupt queue and missing source categories publish UNKNOWN without invented empty clearance',async t=>{
 const f=await fixture(t);await f.pending();await fs.writeFile(path.join(f.queueDir,'queue.json'),'corrupt');const r=(await f.publish()).report;assert.equal(r.categories.find(c=>c.category==='outbound-queue').status,'UNKNOWN');assert(!r.facts.some(x=>x.category==='outbound-queue'));assert.equal(r.complete,false);
 const partial=(await f.publish(f.target,{receiver:{inventory:async()=>{throw Error('Unavailable source');}}})).report;assert(partial.categories.every(c=>c.status==='UNKNOWN'));assert.equal((await f.list()).devices[0].status,'PARTIAL');
});

test('Guardian consumes authenticated evidence, keeps recovery/completeness UNKNOWN and invalidates stale consent guards',async t=>{
 const f=await fixture(t);await f.pending();await f.publish();const owner=(await f.host.store.snapshot(f.host.projectId)).actor.id;
 const guardian=createGuardianStore(path.join(f.root,'guardian.json'),f.host.store,{protection:f.protection,collect:async()=>({transfers:[],queue:[],queueKnown:true,inventory:await f.list()})});
 const request={version:1,projectId:f.host.projectId,action:'guardian-create',operation:{id:randomUUID(),planId:randomUUID(),baseVersion:0,departingId:f.principalId,successorId:owner,proposal:'remove-membership',actions:['settle-pending-deliveries']}};
 const reply=validateGuardianReply(await guardian.handle(null,request),f.target);assert.equal(reply.readiness[0].checks.find(c=>c.code==='device-inventory').status,'BLOCKED');assert.equal(reply.readiness[0].checks.find(c=>c.code==='recovery-capability').status,'UNKNOWN');assert.equal(reply.readiness[0].ready,false);
 const first=reply.records[0];const same=await guardian.handle(null,{version:1,action:'guardian-list',projectId:f.host.projectId});assert.equal(same.records[0].version,first.version);
 f.advance(INVENTORY_TTL+1);const stale=await guardian.handle(null,{version:1,action:'guardian-list',projectId:f.host.projectId});assert.equal(stale.records[0].status,'stale');assert.equal(stale.readiness[0].checks.find(c=>c.code==='device-inventory').status,'BLOCKED');
});

test('IPC permits only collection/inspection controls and rejects renderer evidence and untrusted callers',async t=>{
 const f=await fixture(t),{installSecureContent}=await import('./secure-content-ipc.cjs');t.mock.method(globalThis,'setInterval',()=>({unref(){}}));let handle;
 installSecureContent({ipcMain:{handle:(_n,h)=>handle=h},trusted:e=>{if(!e.trusted)throw Error('Untrusted');},getStore:async()=>f.host.store,inventoryStore:async()=>f.inventory});
 const target={mode:'local',projectId:f.host.projectId};const view=await handle({trusted:true},f.host.projectId,'inventory-list',{target});assert.equal(view.devices[0].status,'MISSING');await assert.rejects(handle({},f.host.projectId,'inventory-list',{target}),/Untrusted/);await assert.rejects(handle({trusted:true},f.host.projectId,'inventory-list',{target,report:{complete:true}}),/client-supplied/);
 const ui=await fs.readFile(new URL('../web/src/DependencyInventory.tsx',import.meta.url),'utf8');for(const text of ['inventory-','Collect this device','UNKNOWN','scope admins'])assert(ui.includes(text));
});

test('one empty report cannot clear a second authenticated device with no report',async t=>{
 const f=await fixture(t),second=await f.endpoint('attacker');second.transport=createRemoteTransport(second.store);const recipientId=await f.trust(f.host,second);await f.trust(second,f.host);
 await f.host.transport.stop();f.target.port=(await f.host.transport.start()).port;
 const offered=await f.host.store.execute(f.host.projectId,{action:'prepare-invitation-draft',recipientId,role:'member',expiresAt:null}),id=offered.invitationDrafts.at(-1).id;await f.host.store.remoteLocal(f.host.projectId,'offer',{invitationId:id});await second.transport.query(f.host.fingerprint,'127.0.0.1',f.target.port,{version:1,action:'accept',invitationId:id});
 await f.publish();const view=await f.list();assert.equal(view.devices.length,2);assert.equal(view.devices.find(d=>d.principalId===recipientId).status,'MISSING');assert.equal(view.devices.find(d=>d.principalId===f.principalId).status,'OBSERVED');assert.equal(view.complete,false);
});

test('duplicate facts, oversized reports and category/state ambiguity fail validation',async t=>{
 const f=await fixture(t),r=(await f.publish()).report,fact={category:'outbound-queue',id:randomUUID(),state:'pending'};
 assert.throws(()=>validateInventoryReport({...r,facts:[fact,fact]}),/fact/);
 assert.throws(()=>validateInventoryReport({...r,facts:[{...fact,category:'save-receipts'}]}),/category/);
 assert.throws(()=>validateInventoryReport({...r,extra:'x'.repeat(65537)}),/limit/);
 const categories=structuredClone(r.categories);categories[0].status='UNKNOWN';assert.throws(()=>validateInventoryReport({...r,categories,facts:[fact]}),/fact/);
});

test('known roster persists provenance and coverage across restart, authority change and removal',async t=>{
 const f=await fixture(t);let v=await f.list();assert.equal(v.coverage.known,1);assert.equal(v.coverage.missing,1);assert.equal(v.devices[0].provenance,'scoped-certificate-membership');assert.equal(v.devices[0].lastTrustedObservation,null);const first=v.devices[0].firstObservedAt;
 await f.publish();f.restart();v=await f.list();assert.equal(v.coverage.currentReports,1);assert.equal(v.coverage.globalCompleteness,'UNKNOWN');assert.equal(v.coverage.browserCoverage,'UNKNOWN');assert.equal(v.devices[0].provenance,'authenticated-report');assert(v.devices[0].lastTrustedObservation);assert.equal(v.devices[0].firstObservedAt,first);
 await f.host.store.execute(f.host.projectId,{action:'change-project-member',principalId:f.principalId,role:'admin'});assert.equal((await f.list()).coverage.stale,1);
 await f.host.store.execute(f.host.projectId,{action:'change-project-member',principalId:f.principalId,remove:true});f.restart();v=await f.list();assert.equal(v.coverage.revoked,1);assert.equal(v.devices[0].participation,'HISTORICAL');assert(!v.devices[0].report);assert.equal(v.coverage.currentReports,0);
});

test('legacy inventory migrates without clearance; corrupted roster and forged coverage fail closed',async t=>{
 const f=await fixture(t);await f.publish();let envelope=JSON.parse(await fs.readFile(f.file,'utf8')),data=JSON.parse(f.protection.open(envelope.sealed));delete data.roster;delete data.enrollments;delete data.settlementJournal;data.version=1;await fs.writeFile(f.file,JSON.stringify({version:1,sealed:f.protection.seal(JSON.stringify(data))}));f.restart();const v=await f.list();assert.equal(v.devices[0].provenance,'authenticated-report');assert.equal(v.complete,false);assert.throws(()=>validateInventoryView({...v,coverage:{...v.coverage,globalCompleteness:'COMPLETE'}},f.target));
 envelope=JSON.parse(await fs.readFile(f.file,'utf8'));data=JSON.parse(f.protection.open(envelope.sealed));data.roster[0].path='PRIVATE';await fs.writeFile(f.file,JSON.stringify({version:1,sealed:f.protection.seal(JSON.stringify(data))}));f.restart();await assert.rejects(f.list(),/corrupt/);
});

test('historical roster retains disappeared bindings without treating them as current',async()=>{
 const {reconcileRoster}=await import('./inventory-roster.mjs');const scope={projectId:randomUUID()},device={fingerprint:'AA:'.repeat(31)+'AA',principalId:randomUUID(),eligible:true},data={roster:[],reports:[]};reconcileRoster(data,{devices:[device]},scope,Date.now());assert.equal(reconcileRoster(data,{devices:[]},scope,Date.now()).length,1);assert.equal(reconcileRoster(data,{devices:[]},{projectId:randomUUID()},Date.now()).length,0);assert.throws(()=>reconcileRoster(data,{devices:[{...device,principalId:randomUUID()}]},scope,Date.now()),/identity binding/);
});

test('coverage stays scoped and stale observations never become fresh after restart',async t=>{
 const f=await fixture(t);await f.publish();const context=(await f.host.store.execute(f.host.projectId,{action:'create-context',name:'Scoped',purpose:''})).contexts[0].id;await f.offer(context);let view=await f.list({...f.target,contextId:context});assert.equal(view.coverage.missing,1);assert.equal(view.devices[0].lastTrustedObservation,null);await f.publish();f.advance(INVENTORY_TTL+1);f.restart();view=await f.list();assert.equal(view.coverage.stale,1);assert.equal(view.coverage.currentReports,0);assert.equal(view.coverage.unregisteredCoverage,'UNKNOWN');
});

async function paired(f,{accept=true}={}){
 const i=await f.native.local(f.host.projectId,'create',{fingerprint:f.peer.fingerprint,deviceName:'PRIVATE native'});
 const act=action=>f.query(f.target,{version:1,action,id:i.id,...(action==='device-request'?{deviceName:'PRIVATE native'}:{})});
 await act('device-request');await f.native.local(f.host.projectId,'approve',{id:i.id,fingerprint:f.peer.fingerprint});
 if(accept)await act('device-accept');return {i,act};
}
async function browserKey(f,{complete=true}={}){
 const keys=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']),publicKey=await webcrypto.subtle.exportKey('jwk',keys.publicKey);
 const proof=async(operation,payload={})=>{const c=await f.browser.challenge({operation,publicKey,payload});return {id:c.id,signature:Buffer.from(await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keys.privateKey,new TextEncoder().encode(c.message))).toString('base64url')};};
 const act=async(operation,payload={})=>f.browser.prove(await proof(operation,payload));
 const invite=await f.browser.local(f.host.projectId,'invite'),invitation=new URL(invite.url).hash.slice('#invite='.length);
 const record=await act('claim',{invitation,name:'PRIVATE browser'});
 const approve=()=>f.browser.local(f.host.projectId,'approve',{fingerprint:record.fingerprint,verifiedFingerprint:record.fingerprint});
 await approve();if(complete)await act('complete');return {record,proof,act,approve};
}

test('accepted native pairing reconciles before first inventory read, persists without scope access and never grants membership',async t=>{
 const f=await fixture(t,{grant:false}),{i,act}=await paired(f);
 await assert.rejects(act('device-accept'));await assert.rejects(f.publish());f.restart();
 let view=await f.list();assert.equal(view.devices.length,1);assert.equal(view.devices[0].provenance,'authorized-enrollment');assert.equal(view.devices[0].principalId,f.principalId);assert.equal(view.devices[0].status,'REVOKED');assert.equal(view.enrollments[0].status,'accepted');assert.equal(view.enrollments[0].inventory,'UNKNOWN');
 const first=view.devices[0].firstObservedAt;await f.offer();view=await f.list();assert.equal(view.devices[0].status,'MISSING');assert.equal(view.devices[0].firstObservedAt,first);
 await f.native.local(f.host.projectId,'revoke',{id:i.id});await f.native.local(f.host.projectId,'revoke',{id:i.id});f.restart();
 view=await f.list();assert.equal(view.enrollments[0].status,'revoked');assert.equal(view.enrollments.length,1);assert.equal(view.devices.length,1);assert.equal(view.devices[0].decommission,'UNKNOWN');await assert.rejects(act('device-reconnect'));
 assert.equal((await f.list({projectId:f.host.otherId})).enrollments.length,0);
});

test('revocation retains unresolved native dependencies through restart and rejects clearance or decommission assertions',async t=>{
 const f=await fixture(t),{i}=await paired(f);await f.pending();const report=(await f.publish()).report,c=await f.begin();
 await f.native.local(f.host.projectId,'revoke',{id:i.id});f.restart();const v=await f.list(),d=v.devices[0];
 assert.equal(d.status,'REVOKED');assert.equal(d.unresolvedDependencies,true);assert(!d.report);assert.equal(d.decommission,'UNKNOWN');assert.equal(v.enrollments[0].participationEvidence,'REVOKED');
 await assert.rejects(f.submit({...report,nonce:c.nonce,facts:[]}));await assert.rejects(f.inventory.handle(null,{version:1,action:'inventory-decommission',projectId:f.host.projectId}));await assert.rejects(f.native.local(f.host.projectId,'decommission',{id:i.id}));
 assert.throws(()=>validateInventoryView({...v,devices:[{...d,decommission:'COMPLETE'}]},f.target));
 const owner=(await f.host.store.snapshot(f.host.projectId)).actor.id;
 const guardian=createGuardianStore(path.join(f.root,'guardian-revoked.json'),f.host.store,{protection:f.protection,collect:async()=>({transfers:[],queue:[],queueKnown:true,inventory:await f.list()})});
 const reply=await guardian.handle(null,{version:1,action:'guardian-create',projectId:f.host.projectId,operation:{id:randomUUID(),planId:randomUUID(),baseVersion:0,departingId:f.principalId,successorId:owner,proposal:'remove-membership',actions:['settle-pending-deliveries']}});
 assert.equal(reply.readiness[0].checks.find(c=>c.code==='device-inventory').status,'BLOCKED');assert.equal(reply.readiness[0].executionAvailable,false);
});

test('browser evidence is only signed key participation, with no native identity, files, contexts or completeness',async t=>{
 const f=await fixture(t),b=await browserKey(f);let v=await f.list();assert.equal(v.devices.length,1);assert.equal(v.coverage.known,1);assert.equal(v.enrollments.length,1);
 const e=v.enrollments[0];assert.equal(e.kind,'browser');assert.equal(e.participationEvidence,'OBSERVED');assert.equal(e.inventory,'UNKNOWN');assert.equal(e.decommission,'UNKNOWN');assert(!('principalId' in e));assert(!/PRIVATE|publicKey|invitation|https:|files|cache|secret/.test(JSON.stringify(e)));
 assert.throws(()=>validateInventoryView({...v,enrollments:[{...e,inventory:'OBSERVED'}]},f.target));assert.throws(()=>validateInventoryView({...v,enrollments:[{...e,files:[]}]},f.target));
 f.restart();assert.equal((await f.list()).enrollments[0].fingerprint,b.record.fingerprint);await b.act('reconnect');
 const context=(await f.host.store.execute(f.host.projectId,{action:'create-context',name:'Protected',purpose:''})).contexts[0].id;
 assert.equal((await f.list({...f.target,contextId:context})).enrollments.length,0);assert.equal((await f.list({projectId:f.host.otherId})).enrollments.length,0);
 assert.equal((await f.list()).enrollments[0].participationEvidence,'STALE');await b.act('reconnect');assert.equal((await f.list()).enrollments[0].participationEvidence,'OBSERVED');
 f.advance(INVENTORY_TTL+1);f.restart();assert.equal((await f.list()).enrollments[0].participationEvidence,'STALE');
});

test('browser revocation invalidates Guardian guard, rejects pending proofs and survives duplicate revocation and restart',async t=>{
 const f=await fixture(t),b=await browserKey(f),owner=(await f.host.store.snapshot(f.host.projectId)).actor.id;
 const guardian=createGuardianStore(path.join(f.root,'guardian-browser.json'),f.host.store,{protection:f.protection,collect:async()=>({transfers:[],queue:[],queueKnown:true,inventory:await f.list()})});
 const created=await guardian.handle(null,{version:1,action:'guardian-create',projectId:f.host.projectId,operation:{id:randomUUID(),planId:randomUUID(),baseVersion:0,departingId:f.principalId,successorId:owner,proposal:'remove-membership',actions:['settle-pending-deliveries']}});
 const proof=await b.proof('reconnect');await f.browser.local(f.host.projectId,'revoke',{fingerprint:b.record.fingerprint});await assert.rejects(f.browser.prove(proof));await assert.rejects(f.browser.prove(proof));await f.browser.local(f.host.projectId,'revoke',{fingerprint:b.record.fingerprint});f.restart();
 const reply=validateGuardianReply(await guardian.handle(null,{version:1,action:'guardian-list',projectId:f.host.projectId}),f.target);
 assert.equal(reply.inventory.enrollments.length,1);assert.equal(reply.inventory.enrollments[0].participationEvidence,'REVOKED');assert.equal(reply.inventory.coverage.browserCoverage,'UNKNOWN');assert.equal(reply.records[0].status,'stale');assert.notEqual(reply.records[0].observedGuard,created.records[0].observedGuard);assert.equal(reply.readiness[0].executionAvailable,false);assert.equal(reply.readiness[0].checks.find(c=>c.code==='device-inventory').status,'UNKNOWN');await assert.rejects(b.act('reconnect'));
});

test('native and browser approvals bind current authority and require explicit reapproval after changes',async t=>{
 const f=await fixture(t),n=await paired(f,{accept:false}),b=await browserKey(f,{complete:false});
 await f.host.store.execute(f.host.projectId,{action:'change-project-member',principalId:f.principalId,role:'admin'});
 await assert.rejects(n.act('device-accept'));await assert.rejects(b.act('complete'),/Host approval/);
 await f.native.local(f.host.projectId,'approve',{id:n.i.id,fingerprint:f.peer.fingerprint});await b.approve();await n.act('device-accept');const proof=await b.proof('complete');await f.browser.prove(proof);await assert.rejects(f.browser.prove(proof));await assert.rejects(n.act('device-accept'));
 assert.equal((await f.list()).enrollments.length,2);
});

test('enrollment reconciliation is idempotent, rejects rollback/rebinding and retains missing historical sources',()=>{
 const scope={projectId:randomUUID()},data={enrollments:[]},now=Date.now(),revision='a'.repeat(64),record={kind:'browser',id:randomUUID(),fingerprint:'b'.repeat(64),status:'accepted',updatedAt:now,lastSeen:now,authorityRevision:revision};
 const first=reconcileEnrollments(data,scope,[record],now,revision);assert.deepEqual(reconcileEnrollments(data,scope,[record],now,revision),first);assert.equal(data.enrollments.length,1);
 assert.throws(()=>reconcileEnrollments(data,scope,[record,record],now,revision),/Duplicate/);
 for(const change of [{fingerprint:'c'.repeat(64)},{updatedAt:now-1},{lastSeen:now-1},{status:'approved'}])assert.throws(()=>reconcileEnrollments(data,scope,[{...record,...change}],now,revision),/regressed/);
 reconcileEnrollments(data,scope,[{...record,status:'revoked'}],now,revision);assert.throws(()=>reconcileEnrollments(data,scope,[record],now,revision),/regressed/);
 assert.equal(reconcileEnrollments(data,scope,[],now,revision)[0].participationEvidence,'UNKNOWN');assert.equal(reconcileEnrollments(data,{projectId:randomUUID()},[],now,revision).length,0);
});

test('legacy browser observations are UNKNOWN until signed reconnect and corrupt source evidence is preserved',async t=>{
 const f=await fixture(t),b=await browserKey(f);let envelope=JSON.parse(await fs.readFile(f.browserFile,'utf8')),data=JSON.parse(f.protection.open(envelope.sealed));delete data.devices[0].observationRevision;delete data.devices[0].approvalRevision;await fs.writeFile(f.browserFile,JSON.stringify({version:1,sealed:f.protection.seal(JSON.stringify(data))}));f.restart();
 assert.equal((await f.list()).enrollments[0].participationEvidence,'UNKNOWN');await b.act('reconnect');assert.equal((await f.list()).enrollments[0].participationEvidence,'OBSERVED');
 await fs.writeFile(f.browserFile,'corrupt browser evidence');await assert.rejects(f.list(),/corrupt/);assert.equal(await fs.readFile(f.browserFile,'utf8'),'corrupt browser evidence');
});

test('version 2 migration preserves native evidence; lost browser source retains unknown history and corrupt roster fails closed',async t=>{
 const f=await fixture(t);await f.pending();await f.publish();const b=await browserKey(f);await f.list();
 let envelope=JSON.parse(await fs.readFile(f.file,'utf8')),data=JSON.parse(f.protection.open(envelope.sealed));data.version=2;delete data.enrollments;delete data.settlementJournal;await fs.writeFile(f.file,JSON.stringify({version:1,sealed:f.protection.seal(JSON.stringify(data))}));f.restart();
 let v=await f.list();assert.equal(v.devices[0].unresolvedDependencies,true);assert.equal(v.enrollments[0].fingerprint,b.record.fingerprint);
 // Model a missing source using another protected empty registry, preserving the original.
 const absent=createBrowserEnrollment(path.join(f.root,'absent-browser.json'),{protection:f.protection,authorize:async()=>{},origin:()=>''});
 const inventory=createDependencyInventory(f.file,f.host.store,{protection:f.protection,withLifecycleEvidence:(scope,operation)=>absent.withInventoryEvidence(scope,operation)});
 v=await inventory.list(null,f.target);assert.equal(v.enrollments[0].participationEvidence,'UNKNOWN');assert.equal(v.devices[0].unresolvedDependencies,true);
 envelope=JSON.parse(await fs.readFile(f.file,'utf8'));data=JSON.parse(f.protection.open(envelope.sealed));data.enrollments[0].status='decommissioned';const corrupt=JSON.stringify({version:1,sealed:f.protection.seal(JSON.stringify(data))});await fs.writeFile(f.file,corrupt);f.restart();await assert.rejects(f.list(),/corrupt/);assert.equal(await fs.readFile(f.file,'utf8'),corrupt);
});

async function hostedDependency(f,scope=f.target,complete=true){
 const id=randomUUID(),bytes=Buffer.from('PRIVATE settlement payload');
 const call=q=>f.host.content.handle(null,{version:1,projectId:scope.projectId,...(scope.contextId?{contextId:scope.contextId}:{}),...q});
 await call({action:'content-create',id,name:'PRIVATE.bin',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),recipientId:f.principalId});
 await call({action:'content-chunk',id,index:0,data:bytes.toString('base64')});if(complete)await call({action:'content-complete',id});await f.publish(scope);
 const observation=(await f.list(scope)).dependencies.find(o=>o.fact.id===id&&o.fact.state==='inbound-pending');assert(observation.hostBinding);
 return {id,call,observation,paths:[path.join(f.root,'host-content','objects',id+'.bin'),path.join(f.root,'host-content','objects',id+'.bin.json'),path.join(f.root,'host-content','objects','.transfers',id)]};
}
const settlementOperation=o=>({id:randomUUID(),observationId:o.id,observationDigest:o.digest,sourceFingerprint:o.sourceFingerprint,authorityRevision:o.authorityRevision,policyVersion:SETTLEMENT_POLICY});
const settle=(f,operation,scope=f.target)=>f.inventory.handle(null,{version:1,action:'inventory-settle',projectId:scope.projectId,...(scope.contextId?{contextId:scope.contextId}:{}),operation});

test('settlement verifies exact host withdrawal, preserves immutable audit and restart/idempotent receipt without claiming cleanup',async t=>{
 const f=await fixture(t),h=await hostedDependency(f),first=structuredClone(h.observation),attempt=settlementOperation(first);
 let view=await settle(f,attempt);assert.equal(settlementState(view.dependencies[0]),'UNRESOLVED');assert.equal(view.devices[0].settlement.knownDependencies,'UNRESOLVED');assert.equal((await fs.stat(h.paths[0])).isFile(),true);
 // Recipient acknowledgement is never withdrawal/physical absence evidence.
 await f.query(f.target,{version:1,action:'content-receipt',projectId:f.host.projectId,id:h.id,delivery:'Applied',sha256:createHash('sha256').update('PRIVATE settlement payload').digest('hex')});
 view=await settle(f,settlementOperation(first));assert.equal(settlementState(view.dependencies[0]),'UNRESOLVED');
 await h.call({action:'content-cancel',id:h.id});const operation=settlementOperation(first);view=validateInventoryView(await settle(f,operation),f.target);
 const o=view.dependencies[0];assert.equal(settlementState(o),'SETTLED');assert.deepEqual(o.history.slice(0,first.history.length),first.history);assert.equal(o.digest,first.digest);assert.deepEqual(o.history.slice(-3).map(e=>e.state),['SETTLEMENT_PROPOSED','EVIDENCE_VERIFIED','SETTLED']);assert.equal(o.history.at(-2).evidence.claim,'host-managed-payload-absent');
 assert.equal(view.devices[0].unresolvedDependencies,false);assert.equal(view.devices[0].settlement.knownDependencies,'VERIFIED_SETTLED');assert.equal(view.devices[0].settlement.status,'UNKNOWN');assert.equal(view.devices[0].decommission,'UNKNOWN');assert.equal(view.coverage.globalCompleteness,'UNKNOWN');
 assert(!/PRIVATE|\.bin|payload paths|secret|127\.0\.0\.1/.test(JSON.stringify(view)));assert(!(await fs.readFile(f.file,'utf8')).includes(first.id));
 f.restart();view=await settle(f,operation);assert.deepEqual(view.dependencies[0],o);assert.equal(view.devices[0].settlement.settled,1);await assert.rejects(settle(f,{...operation,observationDigest:'f'.repeat(64)}));
});

test('settlement rejects forged identities, policy/evidence, stale authority and cross-scope references through TLS and IPC',async t=>{
 const f=await fixture(t),h=await hostedDependency(f),operation=settlementOperation(h.observation);
 for(const change of [{sourceFingerprint:f.host.fingerprint},{observationId:randomUUID()},{observationDigest:'f'.repeat(64)},{authorityRevision:'f'.repeat(64)},{policyVersion:'admin-checkbox-v1'},{evidence:{removed:true}},{approved:true}])await assert.rejects(settle(f,{...operation,...change}));
 await assert.rejects(settle(f,operation,{projectId:f.host.otherId}));await assert.rejects(settle(f,operation,{...f.target,contextId:randomUUID()}));
 await assert.rejects(f.query(f.target,{version:1,action:'inventory-settle',projectId:f.host.projectId,operation}));
 const {installSecureContent}=await import('./secure-content-ipc.cjs');t.mock.method(globalThis,'setInterval',()=>({unref(){}}));let ipc;
 installSecureContent({ipcMain:{handle:(_n,h)=>ipc=h},trusted:e=>{if(!e.trusted)throw Error('Untrusted');},getStore:async()=>f.host.store,inventoryStore:async()=>f.inventory});
 const target={mode:'local',projectId:f.host.projectId};await assert.rejects(ipc({},f.host.projectId,'inventory-settle',{target,operation}),/Untrusted/);await assert.rejects(ipc({trusted:true},f.host.projectId,'inventory-settle',{target,operation,evidence:{removed:true}}),/client-supplied/);
 await h.call({action:'content-cancel',id:h.id});const reply=await ipc({trusted:true},f.host.projectId,'inventory-settle',{target,operation});assert.equal(reply.devices[0].settlement.settled,1);
 // A new remote manager must use a new observation under its current authority.
 await f.host.store.execute(f.host.projectId,{action:'change-project-member',principalId:f.principalId,role:'admin'});await assert.rejects(settle(f,operation));const newer=await hostedDependency(f);await newer.call({action:'content-cancel',id:newer.id});
 const remote=await f.query(f.target,{version:1,action:'inventory-settle',projectId:f.host.projectId,operation:settlementOperation(newer.observation)});assert.equal(settlementState(remote.dependencies.find(o=>o.id===newer.observation.id)),'SETTLED');
});

test('absent host bytes alone, tombstone alone and altered transfer binding cannot establish settlement',async t=>{
 const f=await fixture(t),h=await hostedDependency(f);await h.call({action:'content-cancel',id:h.id});
 const index=path.join(f.root,'host-content','index.json'),original=await fs.readFile(index,'utf8'),data=JSON.parse(original);data.records[0].purged=false;await fs.writeFile(index,JSON.stringify(data));
 let view=await settle(f,settlementOperation(h.observation));assert.equal(settlementState(view.dependencies[0]),'UNRESOLVED');
 data.records[0].purged=false;data.records[0].status='active';delete data.records[0].withdrawal;await fs.writeFile(index,JSON.stringify(data));view=await settle(f,settlementOperation(h.observation));assert.equal(settlementState(view.dependencies[0]),'UNRESOLVED');
 await fs.writeFile(index,original);await fs.writeFile(h.paths[0],'remaining bytes');view=await settle(f,settlementOperation(h.observation));assert.equal(settlementState(view.dependencies[0]),'UNRESOLVED');assert.equal(await fs.readFile(h.paths[0],'utf8'),'remaining bytes');
 // Existing authorized cancel owns cleanup; the verifier never removes this residue.
 await h.call({action:'content-cancel',id:h.id});view=await settle(f,settlementOperation(h.observation));assert.equal(settlementState(view.dependencies[0]),'SETTLED');
 const changed=JSON.parse(await fs.readFile(index,'utf8'));changed.records[0].sha256='e'.repeat(64);await fs.writeFile(index,JSON.stringify(changed));f.restart();view=await f.list();assert.equal(settlementState(view.dependencies[0]),'INVALIDATED');assert.equal(view.devices[0].unresolvedDependencies,true);
 view=await settle(f,settlementOperation(h.observation));assert.equal(settlementState(view.dependencies[0]),'UNRESOLVED');assert.equal(view.dependencies[0].history.at(-1).reason,'binding-mismatch');
});

test('queue/cache/save dependencies remain unsupported; a later empty report cannot erase their audit or blockers',async t=>{
 const f=await fixture(t);await f.pending();const cacheId=randomUUID(),saveId=randomUUID();
 await f.publish(f.target,{receiver:{inventory:async()=>({'inbound-deliveries':[{id:cacheId,state:'download-incomplete'}],'save-receipts':[{id:saveId,state:'save-incomplete'}]})}});
 const before=(await f.list()).dependencies;assert.equal(before.length,3);
 for(const o of before){const view=await settle(f,settlementOperation(o));assert.equal(settlementState(view.dependencies.find(x=>x.id===o.id)),'UNKNOWN');}
 await f.publish(f.target,{queue:{inventory:async()=>[]},receiver:{inventory:async()=>({'inbound-deliveries':[],'save-receipts':[]})}});f.restart();const view=await f.list();assert.equal(view.devices[0].status,'OBSERVED');assert.equal(view.devices[0].unresolvedDependencies,true);assert.equal(view.devices[0].settlement.unsupported,3);assert.equal(view.devices[0].settlement.status,'BLOCKED');assert.equal(view.dependencies.length,3);assert(!view.dependencies.some(o=>o.history.some(e=>e.state==='EVIDENCE_VERIFIED')));
});

test('new conflicting observations reopen settlement while preserving prior verification and unrelated scope isolation',async t=>{
 const f=await fixture(t),h=await hostedDependency(f),report=(await f.list()).devices[0].report;await h.call({action:'content-cancel',id:h.id});await settle(f,settlementOperation(h.observation));
 await f.publish();let view=await f.list();assert.equal(view.devices[0].settlement.settled,1);assert.equal(view.dependencies.length,1);
 const challenge=await f.begin();await f.submit({...report,nonce:challenge.nonce,authorityRevision:challenge.authorityRevision,generatedAt:new Date().toISOString()});view=await f.list();assert.equal(view.dependencies.length,2);assert.equal(settlementState(view.dependencies[0]),'INVALIDATED');assert(view.dependencies[0].history.some(e=>e.state==='EVIDENCE_VERIFIED'));assert.equal(view.devices[0].settlement.unresolved,1);assert.equal(view.devices[0].settlement.settled,0);
 const context=(await f.host.store.execute(f.host.projectId,{action:'create-context',name:'Settlement scope',purpose:''})).contexts[0].id;await f.offer(context);const scoped={...f.target,contextId:context},inside=await hostedDependency(f,scoped);await inside.call({action:'content-cancel',id:inside.id});
 await assert.rejects(settle(f,settlementOperation(inside.observation)));const cv=await settle(f,settlementOperation(inside.observation),scoped);assert.equal(cv.dependencies.length,1);assert.equal(cv.devices[0].settlement.settled,1);assert.equal((await f.list()).dependencies.length,2);
});

test('settled evidence is invalidated by staleness and revocation, and Guardian never enables decommission or handover',async t=>{
 const f=await fixture(t),h=await hostedDependency(f);await h.call({action:'content-cancel',id:h.id});await settle(f,settlementOperation(h.observation));
 const owner=(await f.host.store.snapshot(f.host.projectId)).actor.id,guardian=createGuardianStore(path.join(f.root,'guardian-settlement.json'),f.host.store,{protection:f.protection,collect:async()=>({transfers:[],queue:[],queueKnown:true,inventory:await f.list()})});
 const created=await guardian.handle(null,{version:1,action:'guardian-create',projectId:f.host.projectId,operation:{id:randomUUID(),planId:randomUUID(),baseVersion:0,departingId:f.principalId,successorId:owner,proposal:'remove-membership',actions:['settle-pending-deliveries']}});
 assert.equal(created.readiness[0].checks.find(c=>c.code==='device-inventory').status,'UNKNOWN');assert.equal(created.readiness[0].executionAvailable,false);
 f.advance(INVENTORY_TTL+1);f.restart();const reply=await guardian.handle(null,{version:1,action:'guardian-list',projectId:f.host.projectId});assert.equal(reply.records[0].status,'stale');assert.equal(reply.readiness[0].checks.find(c=>c.code==='device-inventory').status,'BLOCKED');assert.equal(reply.inventory.devices[0].settlement.deviceEvidence,'STALE');assert.equal(settlementState(reply.inventory.dependencies[0]),'INVALIDATED');await assert.rejects(settle(f,settlementOperation(h.observation)));
 await f.host.store.remoteLocal(f.host.projectId,'revoke-peer',{fingerprint:f.peer.fingerprint});f.restart();const view=await f.list();assert.equal(view.devices[0].settlement.deviceEvidence,'REVOKED');assert.equal(view.devices[0].settlement.status,'BLOCKED');await assert.rejects(settle(f,settlementOperation(h.observation)));
});

test('legacy journals never fabricate verification and corrupt immutable observations or audit chains fail closed',async t=>{
 const f=await fixture(t),h=await hostedDependency(f);let envelope=JSON.parse(await fs.readFile(f.file,'utf8')),data=JSON.parse(f.protection.open(envelope.sealed));data.version=3;delete data.settlementJournal;await fs.writeFile(f.file,JSON.stringify({version:1,sealed:f.protection.seal(JSON.stringify(data))}));f.restart();let view=await f.list();const legacy=view.dependencies[0];assert.equal(legacy.legacy,true);assert.equal(legacy.hostBinding,null);await h.call({action:'content-cancel',id:h.id});view=await settle(f,settlementOperation(legacy));assert.equal(settlementState(view.dependencies[0]),'UNKNOWN');
 envelope=JSON.parse(await fs.readFile(f.file,'utf8'));data=JSON.parse(f.protection.open(envelope.sealed));const original=structuredClone(data);
 for(const mutate of [d=>d.settlementJournal.observations[0].fact.id=randomUUID(),d=>d.settlementJournal.observations[0].history.at(-1).state='SETTLED',d=>d.settlementJournal.operations=[],d=>{d.settlementJournal.observations=[];d.settlementJournal.operations=[];}]){
  data=structuredClone(original);mutate(data);const text=JSON.stringify({version:1,sealed:f.protection.seal(JSON.stringify(data))});await fs.writeFile(f.file,text);f.restart();await assert.rejects(f.list(),/corrupt/);assert.equal(await fs.readFile(f.file,'utf8'),text);
 }
});

test('verification holds current authority through persistence and a following revocation reopens the result',async t=>{
 const f=await fixture(t),h=await hostedDependency(f);await h.call({action:'content-cancel',id:h.id});let entered,release;
 const started=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
 const inventory=createDependencyInventory(f.file,f.host.store,{protection:f.protection,inspectDependency:async o=>{entered();await gate;return f.host.content.inspectDependency(o);}});
 const pending=inventory.handle(null,{version:1,action:'inventory-settle',projectId:f.host.projectId,operation:settlementOperation(h.observation)});await started;
 const revoked=f.host.store.remoteLocal(f.host.projectId,'revoke-peer',{fingerprint:f.peer.fingerprint});release();assert.equal((await pending).devices[0].settlement.settled,1);await revoked;
 assert.equal((await inventory.list(null,f.target)).devices[0].settlement.unresolved,1);
});

test('inventory challenge clock uses one sample for the exact expiry interval',async t=>{
 const f=await fixture(t);let clock=Date.now();const inventory=createDependencyInventory(f.file,f.host.store,{protection:f.protection,now:()=>clock++});
 const challenge=await inventory.handle(f.peer.fingerprint,{version:1,action:'inventory-begin',projectId:f.host.projectId});assert.equal(Date.parse(challenge.expiresAt)-Date.parse(challenge.issuedAt),120000);
});

test('offline host-only settlement verifies actual withdrawn bytes without clearing device departure blockers',async t=>{
 const f=await fixture(t),h=await hostedDependency(f,f.target,false);const {OFFLINE_SETTLEMENT_POLICY}=await import('../../packages/core/dependency-settlement.mjs');
 f.advance(INVENTORY_TTL+1);const op={...settlementOperation(h.observation),policyVersion:OFFLINE_SETTLEMENT_POLICY};
 let v=await settle(f,op);assert.equal(settlementState(v.dependencies.find(o=>o.id===h.observation.id)),'UNRESOLVED');
 await h.call({action:'content-cancel',id:h.id});const committed={...op,id:randomUUID()};v=validateInventoryView(await settle(f,committed),f.target);
 assert.equal(settlementState(v.dependencies.find(o=>o.id===h.observation.id)),'SETTLED');assert.equal(v.devices[0].status,'STALE');assert.equal(v.devices[0].settlement.status,'BLOCKED');assert.equal(v.complete,false);assert.equal(v.devices[0].decommission,'UNKNOWN');
 f.restart();v=await settle(f,committed);assert.equal(v.devices[0].settlement.settled,1);assert.equal((await f.list()).devices[0].settlement.settled,1);
 await assert.rejects(f.query(f.target,{version:1,action:'inventory-settle',projectId:f.host.projectId,operation:{...committed,id:randomUUID()}}));
 await f.host.store.remoteLocal(f.host.projectId,'revoke-peer',{fingerprint:f.peer.fingerprint});v=await f.list();assert.equal(v.devices[0].settlement.invalidated,1);await assert.rejects(settle(f,{...committed,id:randomUUID()}));
});
