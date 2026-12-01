import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {createEvidenceOutbox,evidenceDigest} from './testing-evidence-outbox.mjs';
import {createTestingLabStore} from './testing-lab-store.mjs';
import {labFields} from '../../packages/core/testing-lab.mjs';
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'echodrop-offline-evidence-'));t.after(async()=>{assert.equal(path.dirname(root),os.tmpdir());assert(path.basename(root).startsWith('echodrop-offline-evidence-'));await fs.rm(root,{recursive:true,force:true});});
 const seals=new Map(),protection={seal:s=>{const k=randomUUID();seals.set(k,s);return k;},open:k=>{if(!seals.has(k))throw Error('seal');return seals.get(k);}};
 const projectId=randomUUID(),localProjectId=randomUUID(),owner=randomUUID(),peer=randomUUID(),localActor=randomUUID(),pin=Array(32).fill('AA').join(':'),revision='a'.repeat(64);let clock=Date.now(),online=true,drop=false,bad=false,denied=false,posts=0,actor=localActor;
 const collaboration={withGuardianAuthority:async(fp,p,c,fn)=>{if(fp!==null||p!==projectId||c)throw Error('denied');return fn({principalId:owner,authorityRevision:revision,canPlan:true,canContribute:true,members:[{id:owner,role:'owner',status:'active',usable:true}]});},withTestingGuestIdentity:async(fp,p,c,fn)=>{if(p!==projectId||c||fp!==null&&(fp!==pin||denied))throw Error('denied');return fn({principalId:fp?peer:owner,fingerprint:fp,ownerId:owner,ownerRevision:revision,canInvite:fp===null,peers:[{id:peer,fingerprint:pin}]});}};
 const hostFile=path.join(root,'host.json'),host=createTestingLabStore(hostFile,collaboration,{protection,now:()=>clock}),base={version:1,projectId};
 async function create(kind,fields={}){const id=randomUUID();await host.handle(null,{...base,action:'testing-mutate',operation:{id:randomUUID(),kind:'create',recordId:id,baseVersion:0,authorityRevision:revision,value:{kind},fields:labFields(kind,{title:kind,...fields})}});return id;}
 const buildId=await create('build'),caseId=await create('case',{steps:['Observe']}),suiteId=await create('suite',{caseIds:[caseId]}),invitationId=randomUUID();
 const guest=(fp,kind,value={},rev)=>host.handle(fp,{...base,action:'testing-guest',invitationId,operation:{id:randomUUID(),kind,revision:rev,value}});
 await guest(null,'create',{principalId:peer,buildId,suiteId,expiresAt:clock+3600000},revision);let view=await guest(pin,'guest-read');view=await guest(pin,'accept',{},view.revision);view=await guest(pin,'start',{},view.revision);const runId=view.runs[0].id;
 const target={mode:'remote',projectId,fingerprint:pin,host:'127.0.0.1',port:1234},file=path.join(root,'outbox.json');
 const query=async(_target,q)=>{if(!online||denied)throw Error('offline/identity unavailable');if(q.operation.kind==='evidence')posts++;const reply=await host.handle(pin,q);if(drop&&q.operation.kind==='evidence'){drop=false;throw Error('lost ack');}if(bad&&q.operation.kind==='evidence')return {...reply,evidence:reply.evidence.map(e=>({...e,sha256:'f'.repeat(64)}))};return reply;};
 const options={protection,authorize:async p=>{assert.equal(p,localProjectId);return actor;},query,now:()=>clock};let box=createEvidenceOutbox(file,options);
 const call=(action,value={})=>box.run(localProjectId,target,action,value),draft=()=>call('create',{invitationId,runId,label:'Reviewed trace',text:'Offline observation retained.'}),queued=async()=>{const r=(await draft()).at(-1);return (await call('queue',{id:r.id,reviewed:true})).find(x=>x.id===r.id);};
 return {file,hostFile,protection,host,base,invitationId,runId,revision,pin,target,localProjectId,call,draft,queued,guest,query,options,get posts(){return posts;},offline:()=>{online=false;},online:()=>{online=true;},drop:()=>{drop=true;},bad:v=>{bad=v;},deny:()=>{denied=true;},actor:()=>{actor=randomUUID();},advance:n=>{clock+=n;},restart:()=>{box=createEvidenceOutbox(file,options);}};
}
test('offline creation and consented queue persist across restart without sending payloads',async t=>{
 const f=await fixture(t);f.offline();const r=(await f.draft())[0];assert.equal(r.status,'local-only');await assert.rejects(f.call('retry',{id:r.id}));await assert.rejects(f.call('queue',{id:r.id,reviewed:false}));await f.call('queue',{id:r.id,reviewed:true});f.restart();assert.equal((await f.call('list'))[0].status,'queued');assert.equal(f.posts,0);assert(!(await fs.readFile(f.file,'utf8')).includes('Offline observation'));
});
test('real host integration retries offline failure, validates acknowledgment and avoids duplicate delivery',async t=>{
 const f=await fixture(t),r=await f.queued();f.offline();let row=(await f.call('retry',{id:r.id}))[0];assert.equal(row.status,'failed');assert.equal(row.lastSyncedAt,null);f.restart();f.online();row=(await f.call('retry',{id:r.id}))[0];assert.equal(row.status,'synced');assert(row.lastSyncedAt);await f.call('retry',{id:r.id});assert.equal(f.posts,1);assert.equal((await f.guest(f.pin,'guest-read')).evidence.length,1);
});
test('lost acknowledgment recovers from host receipt after restart without duplicate evidence',async t=>{
 const f=await fixture(t),r=await f.queued();f.drop();assert.equal((await f.call('retry',{id:r.id}))[0].status,'failed');f.restart();assert.equal((await f.call('retry',{id:r.id}))[0].status,'synced');assert.equal(f.posts,1);assert.equal((await f.guest(f.pin,'guest-read')).evidence.length,1);
});
test('expired or revoked invitations block preflight before any evidence is sent',async t=>{
 const f=await fixture(t),r=await f.queued();await f.guest(null,'revoke',{},f.revision);assert.equal((await f.call('retry',{id:r.id}))[0].status,'failed');assert.equal(f.posts,0);assert.equal((await f.call('list'))[0].text,r.text);
 const other=await fixture(t),q=await other.queued();other.advance(3600001);assert.equal((await other.call('retry',{id:q.id}))[0].status,'failed');assert.equal(other.posts,0);
});
test('integrity failures never claim sync; conflicting host revisions preserve both copies',async t=>{
 const f=await fixture(t),r=await f.queued();f.bad(true);assert.equal((await f.call('retry',{id:r.id}))[0].status,'failed');f.bad(false);assert.equal((await f.call('retry',{id:r.id}))[0].status,'synced');
 const g=await fixture(t),q=await g.queued(),view=await g.guest(g.pin,'guest-read');await g.guest(g.pin,'evidence',{runId:g.runId,label:q.label,text:'Different host revision',evidenceId:q.id,version:1,sha256:evidenceDigest('Different host revision')},view.revision);const conflict=(await g.call('retry',{id:q.id}))[0];assert.equal(conflict.status,'conflict');assert.equal(conflict.text,q.text);assert.equal(conflict.conflictingReceipt.text,'Different host revision');assert.equal(g.posts,0);
});
test('host rejects payload digest forgery and never overwrites a stable evidence ID',async t=>{
 const f=await fixture(t),r=await f.queued();let v=await f.guest(f.pin,'guest-read');await assert.rejects(f.guest(f.pin,'evidence',{runId:f.runId,label:r.label,text:r.text,evidenceId:r.id,version:1,sha256:'0'.repeat(64)},v.revision),/integrity/);await f.call('retry',{id:r.id});v=await f.guest(f.pin,'guest-read');await assert.rejects(f.guest(f.pin,'evidence',{runId:f.runId,label:r.label,text:'Changed',evidenceId:r.id,version:1,sha256:evidenceDigest('Changed')},v.revision),/conflict/);assert.equal((await f.guest(f.pin,'guest-read')).evidence[0].text,r.text);
});
test('interrupted syncing recovers to queued; corrupt local payload remains preserved and blocked',async t=>{
 const f=await fixture(t);await f.queued();let e=JSON.parse(await fs.readFile(f.file,'utf8')),rows=JSON.parse(f.protection.open(e.sealed));rows[0].status='syncing';await fs.writeFile(f.file,JSON.stringify({version:1,sealed:f.protection.seal(JSON.stringify(rows))}));f.restart();assert.equal((await f.call('list'))[0].status,'queued');
 e=JSON.parse(await fs.readFile(f.file,'utf8'));rows=JSON.parse(f.protection.open(e.sealed));rows[0].text='tampered';const corrupted=JSON.stringify({version:1,sealed:f.protection.seal(JSON.stringify(rows))});await fs.writeFile(f.file,corrupted);f.restart();await assert.rejects(f.call('list'),/corrupt/);assert.equal(await fs.readFile(f.file,'utf8'),corrupted);
});
test('local identity and recipient scope isolate retained evidence; revoked peer sends no payload',async t=>{
 const f=await fixture(t),r=await f.queued();f.deny();assert.equal((await f.call('retry',{id:r.id}))[0].status,'failed');assert.equal(f.posts,0);const other=createEvidenceOutbox(f.file,f.options);assert.deepEqual(await other.run(f.localProjectId,{...f.target,contextId:randomUUID()},'list'),[]);f.actor();assert.deepEqual(await f.call('list'),[]);await assert.rejects(f.call('retry',{id:r.id}));
});
