import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {createLabScheduler,nextOccurrence,scheduleZone} from './testing-lab-scheduler.mjs';
import {createTestingLabStore} from './testing-lab-store.mjs';
import {labFields} from '../../packages/core/testing-lab.mjs';
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'echodrop-schedules-'));t.after(async()=>{assert.equal(path.dirname(root),os.tmpdir());assert(path.basename(root).startsWith('echodrop-schedules-'));await fs.rm(root,{recursive:true,force:true});});
 const projectId=randomUUID(),target={mode:'local',projectId},buildId=randomUUID(),suiteId=randomUUID(),caseId=randomUUID(),file=path.join(root,'schedules.json'),seals=new Map();
 const protection={seal:s=>{const id=randomUUID();seals.set(id,s);return id;},open:id=>{if(!seals.has(id))throw Error('Missing seal');return seals.get(id);}};
 let clock=Date.parse('2026-03-07T15:00:00Z'),busy=false,launches=0,approval=async()=>true,executor;
 const view={canWrite:true,authorityRevision:'a'.repeat(64),records:[{id:buildId,kind:'build',status:'active',version:1,fields:{title:'Build'}},{id:suiteId,kind:'suite',status:'active',version:1,fields:{caseIds:[caseId]}},{id:caseId,kind:'case',status:'active',version:1,fields:{title:'fixture case'}}],runs:[]};
 executor=async(s,guard,signal)=>{if(!guard()||signal.aborted)throw Error('cancelled');launches++;const runId=randomUUID();view.runs.push({id:runId,state:'passed',finishedAt:new Date(clock).toISOString()});return {runId};};
 const options={protection,read:async t=>{if(t.projectId!==projectId)throw Error('scope');return structuredClone(view);},execute:(...args)=>executor(...args),confirm:(...args)=>approval(...args),isBusy:()=>busy,now:()=>clock};let scheduler=createLabScheduler(file,options);t.after(()=>scheduler.close());
 const call=(action,value={})=>scheduler.run(projectId,target,'schedule-'+action,value),list=()=>call('list'),add=extra=>call('add',{at:clock+20000,intervalMinutes:5,timeZone:'America/New_York',framework:'jest',buildId,suiteId,...extra});
 return {root,file,target,projectId,buildId,suiteId,caseId,view,protection,options,call,list,add,get scheduler(){return scheduler;},get launches(){return launches;},now:()=>clock,advance:n=>{clock+=n;},busy:v=>{busy=v;},approval:f=>{approval=f;},executor:f=>{executor=f;},restart:()=>{scheduler.close();scheduler=createLabScheduler(file,options);}};
}
test('recurrence is UTC-anchored elapsed time across DST and explicit IANA zones',()=>{
 const at=Date.parse('2026-03-07T10:00:00-05:00'),next=nextOccurrence(at,1440,at);assert.equal(new Date(next).toISOString(),'2026-03-08T15:00:00.000Z');
 const hour=t=>new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'numeric',hourCycle:'h23'}).format(t);assert.equal(hour(at),'10');assert.equal(hour(next),'11');assert.equal(nextOccurrence(at,0,at),null);assert.equal(nextOccurrence(at,5,at+15*60000),at+20*60000);assert.equal(scheduleZone('UTC'),'UTC');assert.throws(()=>scheduleZone('Unknown/Nowhere'));
});
test('recurring occurrence is claimed once under concurrent ticks and terminal results persist',async t=>{
 const f=await fixture(t);await f.add();f.advance(20000);await Promise.all([f.scheduler.tick(),f.scheduler.tick(),f.scheduler.tick()]);assert.equal(f.launches,1);let s=(await f.list())[0];assert.equal(s.history[0].state,'passed');assert.equal(s.history[0].definitionVersion,1);assert.equal(s.history[0].buildId,f.buildId);assert.equal(s.nextAt,f.now()+300000);
 await f.scheduler.tick();assert.equal(f.launches,1);f.advance(300000);await f.scheduler.tick();s=(await f.list())[0];assert.equal(f.launches,2);assert.notEqual(s.history[0].id,s.history[1].id);f.restart();s=(await f.list())[0];assert.equal(s.history[0].state,'passed');assert.equal(s.status,'needs-reauthorization');
});
test('restart skips missed occurrences, requires explicit resume and never replays an old claim',async t=>{
 const f=await fixture(t);await f.add();f.advance(20000);await f.scheduler.tick();f.advance(16*60000);f.restart();let s=(await f.list())[0];assert.equal(s.status,'needs-reauthorization');assert.equal(s.history.at(-1).state,'missed');assert.equal(s.history.at(-1).count,3);await f.scheduler.tick();assert.equal(f.launches,1);
 s=(await f.call('resume',{id:s.id,version:s.version}))[0];assert.equal(s.status,'enabled');assert(s.nextAt>f.now());f.advance(s.nextAt-f.now());await f.scheduler.tick();assert.equal(f.launches,2);
});
test('busy host skips overdue occurrences with a count rather than catch-up executions',async t=>{
 const f=await fixture(t);await f.add();f.busy(true);f.advance(20*60000);await f.scheduler.tick();assert.equal(f.launches,0);f.busy(false);await f.scheduler.tick();const s=(await f.list())[0];assert.equal(s.history[0].state,'missed');assert.equal(s.history[0].count,4);assert(s.nextAt>f.now());assert.equal(f.launches,0);
});
test('pause and edit invalidate an open occurrence approval; resume uses revised bindings',async t=>{
 const f=await fixture(t);let release,opened;const ready=new Promise(r=>{opened=r;});let launched=0;
 f.executor(async(_s,guard,signal)=>{opened();await new Promise(r=>{release=r;});if(!guard()||signal.aborted)throw Error();launched++;return {runId:randomUUID()};});await f.add();f.advance(20000);const tick=f.scheduler.tick();await ready;let s=(await f.list())[0];s=(await f.call('pause',{id:s.id,version:s.version}))[0];release();await tick;assert.equal(launched,0);assert.equal((await f.list())[0].history[0].state,'cancelled');
 f.view.records[0].version=2;await assert.rejects(f.call('resume',{id:s.id,version:s.version}),/changed/);s=(await f.call('edit',{id:s.id,version:s.version,at:f.now()+20000,intervalMinutes:10,timeZone:'Asia/Kolkata',framework:'jest',buildId:f.buildId,suiteId:f.suiteId}))[0];assert.equal(s.bindings[0].version,2);assert.equal(s.history.length,1);assert.equal(s.status,'enabled');
});
test('cancelled definitions survive restart and cannot be resumed or edited',async t=>{
 const f=await fixture(t);let s=(await f.add())[0];await f.call('cancel',{id:s.id,version:s.version});f.restart();s=(await f.list())[0];assert.equal(s.status,'cancelled');f.advance(600000);await f.scheduler.tick();assert.equal(f.launches,0);await assert.rejects(f.call('resume',{id:s.id,version:s.version}),/Cancelled/);await assert.rejects(f.call('edit',{id:s.id,version:s.version,at:f.now()+20000,framework:'jest',buildId:f.buildId,timeZone:'UTC'}),/Cancelled/);
});
test('authority, build and suite versions are revalidated before every occurrence',async t=>{
 const f=await fixture(t);await f.add();f.view.authorityRevision='b'.repeat(64);f.advance(20000);await f.scheduler.tick();let s=(await f.list())[0];assert.equal(s.status,'blocked');assert.equal(f.launches,0);assert.equal(s.history[0].state,'blocked');
 s=(await f.call('edit',{id:s.id,version:s.version,at:f.now()+20000,intervalMinutes:5,timeZone:'UTC',framework:'jest',buildId:f.buildId,suiteId:f.suiteId}))[0];f.view.records.find(r=>r.id===f.caseId).version++;f.advance(20000);await f.scheduler.tick();assert.equal(f.launches,0);assert.equal((await f.list())[0].status,'blocked');
});
test('approval-time changes and stale edit versions fail without overwriting definitions',async t=>{
 const f=await fixture(t);let s=(await f.add())[0];f.approval(async()=>{f.view.authorityRevision='b'.repeat(64);return true;});await assert.rejects(f.call('resume',{id:s.id,version:s.version}),/Authority changed/);f.approval(async()=>true);s=(await f.call('pause',{id:s.id,version:s.version}))[0];await assert.rejects(f.call('cancel',{id:s.id,version:s.version-1}),/Schedule changed/);assert.equal((await f.list())[0].status,'paused');
});
test('approval expiration blocks a late launch and one-time missed schedules need a new time',async t=>{
 const f=await fixture(t);f.executor(async(_s,guard)=>{f.advance(300001);if(!guard())throw Error();throw Error('should never be authorized');});await f.add({intervalMinutes:0});f.advance(20000);await f.scheduler.tick();let s=(await f.list())[0];assert.equal(s.history[0].state,'blocked');assert.equal(s.nextAt,null);s=(await f.call('resume',{id:s.id,version:s.version}))[0];assert.equal(s.status,'completed');assert.match(s.reason,/Edit/);
});
test('legacy one-shot schedules require edited bindings and corrupt storage is preserved',async t=>{
 const f=await fixture(t),legacy=[{id:randomUUID(),projectId:f.projectId,target:f.target,at:f.now()+20000,value:{framework:'jest',buildId:f.buildId},authorityRevision:f.view.authorityRevision,status:'pending'}];await fs.writeFile(f.file,JSON.stringify({version:1,sealed:f.protection.seal(JSON.stringify(legacy))}));let s=(await f.list())[0];assert.equal(s.status,'needs-reauthorization');assert.equal(s.intervalMinutes,0);await assert.rejects(f.call('resume',{id:s.id,version:s.version}),/Edit/);assert.equal(JSON.parse(await fs.readFile(f.file,'utf8')).version,2);
 await fs.writeFile(f.file,'corrupt protected store');f.restart();await assert.rejects(f.list(),/unavailable/);await f.scheduler.tick();assert.equal(f.launches,0);assert.equal(await fs.readFile(f.file,'utf8'),'corrupt protected store');
});
test('remote scope, unauthorized actions and invalid recurrence cannot arm local execution',async t=>{
 const f=await fixture(t);const remote={mode:'remote',projectId:f.projectId,fingerprint:Array(32).fill('AA').join(':'),host:'127.0.0.1',port:1234};await assert.rejects(f.scheduler.run(f.projectId,remote,'schedule-list'),/hosting/);await assert.rejects(f.add({intervalMinutes:1}));await assert.rejects(f.add({timeZone:'Invalid/Zone'}));f.view.canWrite=false;await assert.rejects(f.add(),/Contributor/);await assert.rejects(f.list(),/Contributor/);assert.equal(f.launches,0);
});
test('real controller dispatches recurring synthetic CLI runs with consent and durable history',async t=>{
 const f=await fixture(t),owner=randomUUID();let clock=f.now(),prompts=0;
 const collaboration={withGuardianAuthority:async(fp,p,c,fn)=>{assert.equal(fp,null);assert.equal(p,f.projectId);return fn({principalId:owner,authorityRevision:'a'.repeat(64),canContribute:true,canPlan:true,members:[{id:owner,role:'owner',status:'active',usable:true}]});}};
 const lab=createTestingLabStore(path.join(f.root,'lab.json'),collaboration,{protection:f.protection});const initial=await lab.handle(null,{version:1,action:'testing-read',projectId:f.projectId});const buildId=randomUUID();await lab.handle(null,{version:1,action:'testing-mutate',projectId:f.projectId,operation:{id:randomUUID(),recordId:buildId,baseVersion:0,kind:'create',authorityRevision:initial.authorityRevision,value:{kind:'build'},fields:labFields('build',{title:'Synthetic scheduled build'})}});
 const bin=path.join(f.root,'node_modules','jest','bin');await fs.mkdir(bin,{recursive:true});await fs.writeFile(path.join(bin,'..','package.json'),JSON.stringify({name:'jest',version:'SYNTHETIC-SCHEDULE-CLI'}));await fs.writeFile(path.join(bin,'jest.js'),`require('node:fs').writeFileSync(process.argv.find(x=>x.startsWith('--outputFile=')).slice(13),JSON.stringify({testResults:[{assertionResults:[{title:'scheduled fixture',status:'passed'}]}]}));`);
 const {createTestingLabController}=createRequire(import.meta.url)('./testing-lab-controller.cjs'),controller=createTestingLabController({getStore:async()=>({snapshot:async()=>({})}),getLab:async()=>lab,service:async()=>({}),getProjects:async()=>({projects:[{id:f.projectId,localRoot:f.root}]}),directory:()=>f.root,safeStorage:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()},dialog:{showMessageBox:async()=>{prompts++;return {response:1};}},parent:()=>undefined,now:()=>clock});t.after(()=>controller.close());
 const call=(action,value={})=>controller.run(f.projectId,'schedule-'+action,{target:f.target,value});await call('add',{at:clock+20000,intervalMinutes:5,timeZone:'Asia/Kolkata',framework:'jest',buildId});
 for(let i=0;i<2;i++){clock+=i?300000:20000;await controller.tickSchedules();let rows;const end=Date.now()+10000;do{rows=await call('list');if(rows[0].history.at(-1)?.state==='passed')break;await new Promise(r=>setTimeout(r,25));}while(Date.now()<end);assert.equal(rows[0].history.at(-1).state,'passed');}
 const rows=await call('list');assert.equal(rows[0].history.length,2);assert.equal(prompts,3);assert.equal(rows[0].status,'enabled');assert.equal((await lab.handle(null,{version:1,action:'testing-read',projectId:f.projectId})).runs.length,2);
});
