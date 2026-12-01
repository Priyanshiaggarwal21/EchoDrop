import {createRequire} from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {createTestingLabStore} from './testing-lab-store.mjs';
import {labFields} from '../../packages/core/testing-lab.mjs';
import {createCollaborationStore} from './collaboration-store.mjs';
import {createRemoteTransport} from './remote-transport.mjs';
import {createTestCredentials} from './test-credentials.mjs';
import {readCertificate} from './remote-identity.mjs';
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'echodrop-guests-'));t.after(async()=>{assert.equal(path.dirname(root),os.tmpdir());assert(path.basename(root).startsWith('echodrop-guests-'));await fs.rm(root,{recursive:true,force:true});});
 const seals=new Map(),protection={seal:s=>{const id=randomUUID();seals.set(id,s);return id;},open:id=>{if(!seals.has(id))throw Error('seal');return seals.get(id);}};
 const projectId=randomUUID(),owner=randomUUID(),peer=randomUUID(),pin=Array(32).fill('AA').join(':'),revision='a'.repeat(64);let now=Date.now(),active=true,ownerRevision=revision;
 const check=p=>{if(p!==projectId)throw Error('scope denied');};
 const collaboration={withGuardianAuthority:async(fp,p,c,fn)=>{check(p);if(fp!==null||c)throw Error('content denied');return fn({principalId:owner,authorityRevision:ownerRevision,canContribute:true,canPlan:true,members:[{id:owner,role:'owner',status:'active',usable:true}]});},withTestingGuestIdentity:async(fp,p,c,fn)=>{check(p);if(c||fp!==null&&(fp!==pin||!active))throw Error('identity denied');return fn({principalId:fp?peer:owner,fingerprint:fp,ownerId:owner,ownerRevision,canInvite:fp===null,peers:fp?[]:[{id:peer,fingerprint:pin}]});}};
 const file=path.join(root,'lab.json');let store=createTestingLabStore(file,collaboration,{protection,now:()=>now});
 const read=()=>store.handle(null,{version:1,action:'testing-read',projectId});
 const create=async(kind,fields)=>{const id=randomUUID();await store.handle(null,{version:1,action:'testing-mutate',projectId,operation:{id:randomUUID(),kind:'create',recordId:id,baseVersion:0,authorityRevision:ownerRevision,value:{kind},fields:labFields(kind,{title:kind,...fields})}});return (await read()).records.find(r=>r.id===id);};
 const build=await create('build',{source:'PRIVATE SOURCE LOCATION'}),c=await create('case',{title:'Assigned case',steps:['Observe'],expected:'Expected'}),suite=await create('suite',{caseIds:[c.id]});await create('case',{title:'UNRELATED PRIVATE CASE',steps:['private']});
 const request=(fp,kind,invitationId,value={},rev,opId=randomUUID())=>store.handle(fp,{version:1,action:'testing-guest',projectId,...(invitationId?{invitationId}:{}),operation:{id:opId,kind,revision:rev,value}});
 const invite=async extra=>{const id=randomUUID();await request(null,'create',id,{principalId:peer,buildId:build.id,suiteId:suite.id,expiresAt:now+3600000,...extra},ownerRevision);return request(pin,'guest-read',id);};
 const act=(g,kind,value={},id)=>request(pin,kind,g.invitationId,value,g.revision,id);
 return {root,file,protection,projectId,owner,peer,pin,revision,build,c,suite,read,create,request,invite,act,get store(){return store;},advance:n=>{now+=n;},revokePeer:()=>{active=false;},changeOwner:()=>{ownerRevision='b'.repeat(64);},restart:()=>{store=createTestingLabStore(file,collaboration,{protection,now:()=>now});}};
}
async function passed(f,g){g=await f.act(g,'start');let r=g.runs.at(-1);g=await f.act(g,'step',{runId:r.id,version:r.version,caseId:f.c.id,stepIndex:0,state:'passed',actual:'Observed expected output'});r=g.runs.at(-1);return f.act(g,'finish',{runId:r.id,version:r.version});}
test('guest acceptance is explicit, filtered, durable and never grants general project access',async t=>{
 const f=await fixture(t);let g=await f.invite();assert.deepEqual(g.cases,[]);await assert.rejects(f.act(g,'start'));g=await f.act(g,'accept');assert.equal(g.status,'accepted');assert.equal(g.cases.length,1);
 const encoded=JSON.stringify(g);for(const forbidden of ['PRIVATE SOURCE','UNRELATED PRIVATE','authorityRevision','audit','decisions','members','artifactIds'])assert(!encoded.includes(forbidden),forbidden);
 await assert.rejects(f.store.handle(f.pin,{version:1,action:'testing-read',projectId:f.projectId}));await assert.rejects(f.request(f.pin,'owner-list'));await assert.rejects(f.request(f.pin,'create',randomUUID(),{},f.revision));f.restart();assert.equal((await f.request(f.pin,'guest-read',g.invitationId)).status,'accepted');
});
test('guest expiry, revocation and certificate revocation deny reads, mutations and replay while owner retains history',async t=>{
 const f=await fixture(t);let g=await f.invite(),id=randomUUID();g=await f.act(g,'accept',{},id);await f.request(null,'revoke',g.invitationId,{},f.revision);await assert.rejects(f.act(g,'accept',{},id));await assert.rejects(f.request(f.pin,'guest-read',g.invitationId));
 g=await f.invite();g=await f.act(g,'accept');f.advance(3600001);await assert.rejects(f.act(g,'start'));assert.equal((await f.request(null,'owner-list')).invitations[1].status,'expired');
 g=await f.invite();f.revokePeer();await assert.rejects(f.request(f.pin,'guest-read',g.invitationId));
});
test('guest exact operation replay is idempotent; scope and identity forgery fail closed',async t=>{
 const f=await fixture(t);let g=await f.invite();const id=randomUUID(),old=g;g=await f.act(g,'accept',{},id);assert.equal((await f.act(old,'accept',{},id)).revision,g.revision);await assert.rejects(f.act(g,'start',{},id));
 await assert.rejects(f.request(Array(32).fill('BB').join(':'),'guest-read',g.invitationId));await assert.rejects(f.store.handle(f.pin,{version:1,action:'testing-guest',projectId:randomUUID(),invitationId:g.invitationId,operation:{kind:'guest-read',value:{}}}));await assert.rejects(f.act(g,'start',{buildId:randomUUID()}));await assert.rejects(f.act(g,'runner-start'));f.changeOwner();await assert.rejects(f.act(g,'start'));
});
test('assigned manual test and reviewed text evidence persist; cross-invitation runs and secrets rejected',async t=>{
 const f=await fixture(t);let g=await f.invite();g=await f.act(g,'accept');g=await passed(f,g);assert.equal(g.runs[0].state,'passed');const runId=g.runs[0].id;
 await assert.rejects(f.act(g,'evidence',{runId,label:'Secret',text:'token=do-not-store'}));g=await f.act(g,'evidence',{runId,label:'Reviewed trace',text:'Observed retry after network returned.'});assert.match(g.evidence[0].sha256,/^[a-f0-9]{64}$/);
 let other=await f.invite();other=await f.act(other,'accept');await assert.rejects(f.act(other,'evidence',{runId,label:'Wrong scope',text:'Forged reference'}));assert.deepEqual(other.runs,[]);f.restart();assert.equal((await f.request(f.pin,'guest-read',g.invitationId)).evidence.length,1);
 await f.request(null,'revoke',g.invitationId,{},f.revision);assert.equal((await f.request(null,'owner-list')).invitations[0].evidence.length,1);
});
test('changed assigned records invalidate grants; corrupt guest state is preserved and blocked',async t=>{
 const f=await fixture(t);const g=await f.invite();await f.store.handle(null,{version:1,action:'testing-mutate',projectId:f.projectId,operation:{id:randomUUID(),kind:'revise',recordId:f.c.id,baseVersion:1,authorityRevision:f.revision,fields:{...f.c.fields,steps:['Changed assigned content']}}});await assert.rejects(f.act(g,'accept'));
 const envelope=JSON.parse(await fs.readFile(f.file,'utf8')),data=JSON.parse(f.protection.open(envelope.sealed));data.scopes[0].guestInvitations[0].expiresAt='invalid';const raw=JSON.stringify({version:1,sealed:f.protection.seal(JSON.stringify(data))});await fs.writeFile(f.file,raw);f.restart();await assert.rejects(f.request(null,'owner-list'),/corrupt/);assert.equal(await fs.readFile(f.file,'utf8'),raw);
});
test('independent guest retest verifies the real bug; developer cannot verify own fix',async t=>{
 const f=await fixture(t),bug=await f.create('bug',{buildId:f.build.id,title:'Regression',steps:['Observe'],actual:'Failed',expected:'Pass'}),fixed=await f.create('build',{title:'Fixed build'});
 let b=bug;async function action(value){const v=await f.store.handle(null,{version:1,action:'testing-mutate',projectId:f.projectId,operation:{id:randomUUID(),kind:'bug-action',recordId:b.id,baseVersion:b.version,authorityRevision:f.revision,value}});b=v.records.find(r=>r.id===b.id);}
 await action({action:'triage'});await action({action:'assign',assignee:f.owner});await action({action:'submit-fix',buildId:fixed.id});await action({action:'request-retest'});
 let g=await f.invite({buildId:fixed.id,bugId:bug.id});g=await f.act(g,'accept');await assert.rejects(f.act(g,'verify',{runId:randomUUID()}));g=await passed(f,g);g=await f.act(g,'verify',{runId:g.runs[0].id});assert.equal(g.verified,true);assert.equal((await f.read()).records.find(r=>r.id===bug.id).status,'verified');
});
test('pinned TLS guest invitation works WITHOUT project membership; other tools remain denied',async t=>{
 const f=await fixture(t),transports=[];t.after(async()=>{for(const x of transports)await x.stop();});
 async function endpoint(name){const projectId=randomUUID(),store=createCollaborationStore(path.join(f.root,name+'.json'),async()=>({projects:[{id:projectId,name}]}),undefined,f.protection);await store.snapshot(projectId);const credentials=await createTestCredentials('EchoDrop TEST ONLY guest '+name);await store.remoteLocal(projectId,'import-identity',credentials);return {projectId,store,certificate:credentials.certificate,fingerprint:readCertificate(credentials.certificate).fingerprint};}
 const host=await endpoint('host'),peer=await endpoint('peer');async function trust(a,b){await a.store.remoteLocal(a.projectId,'create-invitee',{displayName:'Trusted external developer'});const person=(await a.store.snapshot(a.projectId)).directory.filter(p=>p.kind==='record').at(-1);await a.store.remoteLocal(a.projectId,'trust-peer',{certificate:b.certificate,fingerprint:b.fingerprint,principalId:person.id});return person.id;}
 const principalId=await trust(host,peer);await trust(peer,host);const lab=createTestingLabStore(path.join(f.root,'tls-lab.json'),host.store,{protection:f.protection});
 const content=async(fp,q)=>host.store.withContentAuthority(fp,q.projectId,q.contextId,()=>({shouldNeverBeVisible:true}));const server=createRemoteTransport(host.store,content,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,lab.handle),client=createRemoteTransport(peer.store);transports.push(server,client);const {port}=await server.start(),query=q=>client.query(host.fingerprint,'127.0.0.1',port,q),base={version:1,projectId:host.projectId};
 const view=await lab.handle(null,{...base,action:'testing-read'});async function create(kind,fields){const id=randomUUID();await lab.handle(null,{...base,action:'testing-mutate',operation:{id:randomUUID(),recordId:id,kind:'create',baseVersion:0,authorityRevision:view.authorityRevision,value:{kind},fields:labFields(kind,{title:kind,...fields})}});return id;}
 const buildId=await create('build',{}),caseId=await create('case',{steps:['Observe']}),suiteId=await create('suite',{caseIds:[caseId]});
 const owner=await lab.handle(null,{...base,action:'testing-guest',operation:{kind:'owner-list'}}),invitationId=randomUUID();await lab.handle(null,{...base,action:'testing-guest',invitationId,operation:{id:randomUUID(),kind:'create',revision:owner.ownerRevision,value:{principalId,buildId,suiteId,expiresAt:Date.now()+3600000}}});
 const read={...base,action:'testing-guest',invitationId,operation:{kind:'guest-read'}};let g=await query(read);g=await query({...read,operation:{id:randomUUID(),kind:'accept',revision:g.revision}});assert.equal(g.status,'accepted');
 async function guestAction(kind,value={}){g=await query({...read,operation:{id:randomUUID(),kind,revision:g.revision,value}});}
 await guestAction('start');let run=g.runs[0];await guestAction('step',{runId:run.id,version:run.version,caseId,stepIndex:0,state:'passed',actual:'Observed over TLS'});run=g.runs[0];await guestAction('finish',{runId:run.id,version:run.version});await guestAction('evidence',{runId:run.id,label:'Reviewed TLS evidence',text:'Retry behavior observed'});assert.equal(g.runs[0].state,'passed');assert.equal(g.evidence.length,1);
 for(const action of ['testing-read','content-info','content-list'])await assert.rejects(query({...base,action}));await assert.rejects(host.store.withGuardianAuthority(peer.fingerprint,host.projectId,undefined,()=>true));
 await lab.handle(null,{...base,action:'testing-guest',invitationId,operation:{id:randomUUID(),kind:'revoke',revision:owner.ownerRevision}});await assert.rejects(query(read));assert.equal((await host.store.snapshot(host.projectId)).members.some(m=>m.principalId===principalId),false);
});


test('guest room scope is explicit and private observations remain invitation-scoped',async t=>{
 const f=await fixture(t),room=await f.create('room',{buildId:f.build.id,scenarioIds:[f.suite.id],objective:'Review assigned workflow'});let g=await f.invite({roomId:room.id});g=await f.act(g,'accept');g=await f.act(g,'message',{text:'Observed a delayed update'});assert.equal(g.messages.length,1);
 let other=await f.invite();other=await f.act(other,'accept');assert.deepEqual(other.messages,[]);await assert.rejects(f.act(other,'message',{text:'No room grant'}));const wrong=await f.create('room',{buildId:f.build.id,scenarioIds:[]});await assert.rejects(f.invite({roomId:wrong.id}));
});
test('guest manual results never silently satisfy the broader project release authority',async t=>{
 const f=await fixture(t);await f.create('criteria',{requireArtifact:false,allowManual:true,suiteIds:[f.suite.id]});let g=await f.invite();g=await f.act(g,'accept');g=await passed(f,g);const v=await f.read();assert.equal(g.runs[0].state,'passed');assert.notEqual(v.runs[0].authorityRevision,v.authorityRevision);assert.equal(v.readiness[0].state,'BLOCKED');
});
test('guest cannot obtain an independent retest invitation for their own submitted fix',async t=>{
 const f=await fixture(t),bug=await f.create('bug',{buildId:f.build.id}),fixed=await f.create('build',{title:'Fixed'});
 // Model a developer who previously had legitimate contributor access; do not grant it to this guest.
 const e=JSON.parse(await fs.readFile(f.file,'utf8')),d=JSON.parse(f.protection.open(e.sealed)),b=d.scopes[0].records.find(r=>r.id===bug.id);b.status='retest-requested';b.history.at(-1).status=b.status;b.fixBuildId=fixed.id;b.fixBuildVersion=fixed.version;b.fixerId=f.peer;b.fixSubmittedAt=new Date().toISOString();await fs.writeFile(f.file,JSON.stringify({version:1,sealed:f.protection.seal(JSON.stringify(d))}));f.restart();await assert.rejects(f.invite({buildId:fixed.id,bugId:bug.id}));
});


test('guest IPC requires native owner invitation consent and forwards only the restricted endpoint',async t=>{
 const f=await fixture(t),{createTestingLabController}=createRequire(import.meta.url)('./testing-lab-controller.cjs');let allow=false;
 const controller=createTestingLabController({getStore:async()=>({snapshot:async()=>({})}),getLab:async()=>f.store,service:async()=>({query:async(_pin,_host,_port,q)=>{assert.equal(q.action,'testing-guest');return f.store.handle(f.pin,q);}}),getProjects:async()=>({projects:[]}),directory:()=>f.root,safeStorage:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()},dialog:{showMessageBox:async()=>({response:allow?1:0})},parent:()=>undefined});t.after(()=>controller.close());
 const target={mode:'local',projectId:f.projectId},invitationId=randomUUID(),operation={id:randomUUID(),kind:'create',revision:f.revision,value:{principalId:f.peer,buildId:f.build.id,suiteId:f.suite.id,expiresAt:Date.now()+3600000}};
 await assert.rejects(controller.run(f.projectId,'guest',{target,value:{invitationId,operation}}),/declined/);assert.equal((await f.request(null,'owner-list')).invitations.length,0);allow=true;await controller.run(f.projectId,'guest',{target,value:{invitationId,operation}});
 const remote={mode:'remote',projectId:f.projectId,fingerprint:f.pin,host:'127.0.0.1',port:1234};const offered=await controller.run(f.projectId,'guest',{target:remote,value:{invitationId,operation:{kind:'guest-read'}}});assert.equal(offered.status,'offered');await assert.rejects(controller.run(f.projectId,'guest',{target:remote,value:{invitationId,operation}}),/hosting desktop/);
});


test('guest mutation identity cannot be replayed against another invitation',async t=>{
 const f=await fixture(t),first=await f.invite(),second=await f.invite(),id=randomUUID();const accepted=await f.act(first,'accept',{},id);assert.equal((await f.act(first,'accept',{},id)).revision,accepted.revision);await assert.rejects(f.act(second,'accept',{},id),/replay mismatch/);f.restart();assert.equal((await f.request(f.pin,'guest-read',second.invitationId)).status,'offered');
});
