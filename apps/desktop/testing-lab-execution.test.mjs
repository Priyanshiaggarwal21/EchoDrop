import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {detectLabRunners,executeLabRunner,inspectLabEnvironment,labProjectRoot,parseLabResult,redactRunnerOutput,runnerCommand} from './testing-lab-runners.mjs';
import {createTestingLabStore} from './testing-lab-store.mjs';
import {labFields} from '../../packages/core/testing-lab.mjs';
const {createTestingLabController}=createRequire(import.meta.url)('./testing-lab-controller.cjs');
// A real child process with a deliberately synthetic CLI contract; not an installed Jest claim.
const report=`const fs=require('node:fs');fs.writeFileSync(process.argv.find(x=>x.startsWith('--outputFile=')).slice(13),JSON.stringify({testResults:[{assertionResults:[{title:'fixture assertion',status:'passed'}]}]}));`;
async function fixture(t,script=report){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'echodrop-execution-'));
 t.after(async()=>{assert.equal(path.dirname(root),os.tmpdir());assert(path.basename(root).startsWith('echodrop-execution-'));await fs.rm(root,{recursive:true,force:true});});
 const bin=path.join(root,'node_modules','jest','bin');await fs.mkdir(bin,{recursive:true});const entry=path.join(bin,'jest.js');await fs.writeFile(entry,script);await fs.writeFile(path.join(bin,'..','package.json'),JSON.stringify({name:'jest',version:'30.0.0'}));
 // Test encryption simulates protected storage; native OS key-store validation remains separate.
 const key=randomBytes(32),safeStorage={isEncryptionAvailable:()=>true,encryptString:s=>{const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv),b=Buffer.concat([c.update(s,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),b]);},decryptString:b=>{const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return Buffer.concat([d.update(b.subarray(28)),d.final()]).toString();}};
 const protection={seal:s=>safeStorage.encryptString(s).toString('base64'),open:s=>safeStorage.decryptString(Buffer.from(s,'base64'))};
 const projectId=randomUUID(),contextId=randomUUID(),owner=randomUUID(),peer=randomUUID();let revision='a'.repeat(64),write=true,denied=false;
 const collaboration={withGuardianAuthority:async(fp,p,c,fn)=>{if(denied||p!==projectId||c!==undefined&&c!==contextId||fp&&fp!==peer)throw Error('denied');return fn({principalId:fp??owner,authorityRevision:revision,canContribute:write,canPlan:!fp,local:!fp,members:[{id:owner,role:'owner',status:'active',usable:true},{id:peer,role:'member',status:'active',usable:true}]});}};
 const file=path.join(root,'lab.json');let store=createTestingLabStore(file,collaboration,{protection});
 const target={mode:'local',projectId};
 const read=()=>store.handle(null,{version:1,action:'testing-read',projectId});
 const mutate=async(kind,id,value,fields,internal=false)=>store[internal?'internal':'handle'](...(internal?[]:[null]),{version:1,action:'testing-mutate',projectId,operation:{id:randomUUID(),kind,recordId:id,baseVersion:0,authorityRevision:revision,...(value?{value}:{}),...(fields?{fields}:{})}});
 const create=async(kind,fields={})=>{const id=randomUUID();await mutate('create',id,{kind},labFields(kind,{title:kind,...fields}));return (await read()).records.find(r=>r.id===id);};
 const build=await create('build');let prompt=async()=>({response:1});
 const options={getStore:async()=>({snapshot:async()=>({})}),getLab:async()=>store,service:async()=>({}),getProjects:async()=>({projects:[{id:projectId,localRoot:root}]}),directory:()=>root,safeStorage,dialog:{showMessageBox:(...args)=>prompt(...args)},parent:()=>undefined};
 const controller=createTestingLabController(options);t.after(()=>controller.close());
 const call=(action,value={})=>controller.run(projectId,action,{target,value});
 const settled=async id=>{const end=Date.now()+15000;while(Date.now()<end){const r=(await read()).runs.find(r=>r.id===id);if(r&&r.state!=='running')return r;const state=await call('execution-status');if(state.state==='result-unavailable')throw Error(state.message);await new Promise(r=>setTimeout(r,25));}throw Error('Run did not settle');};
 return {root,entry,projectId,contextId,owner,peer,target,build,controller,options,protection,read,create,mutate,call,settled,get store(){return store;},setPrompt:p=>{prompt=p;},changeAuthority:()=>{revision='b'.repeat(64);},deny:()=>{denied=true;},setWrite:v=>{write=v;},restart:()=>{store=createTestingLabStore(file,collaboration,{protection});}};
}

test('execution: reject relative roots, drive roots and external package junctions without launching',async t=>{
 const f=await fixture(t);await assert.rejects(labProjectRoot('.'),/absolute/);await assert.rejects(labProjectRoot(path.parse(f.root).root),/filesystem root/);
 const inside=path.join(f.root,'nested');await fs.mkdir(path.join(inside,'node_modules'),{recursive:true});await fs.symlink(path.join(f.root,'node_modules','jest'),path.join(inside,'node_modules','jest'),process.platform==='win32'?'junction':'dir');
 assert.deepEqual(await detectLabRunners(inside),[]);assert.equal((await detectLabRunners(f.root))[0].detection,'project-local package files; execution not yet verified');
});
test('execution: all fixed adapters classify supported versions from local metadata without invoking project scripts',async t=>{
 const f=await fixture(t);
 const install=async(pkg,version,entry)=>{const dir=path.join(f.root,'node_modules',pkg);await fs.mkdir(path.dirname(path.join(dir,entry)),{recursive:true});await fs.writeFile(path.join(dir,'package.json'),JSON.stringify({name:pkg,version}));await fs.writeFile(path.join(dir,entry),'fixture adapter; never executed');};
 await fs.writeFile(path.join(f.root,'node_modules','jest','package.json'),JSON.stringify({name:'jest',version:'30.0.0'}));
 await install('@playwright/test','1.50.0','cli.js');await install('vitest','4.0.0','vitest.mjs');
 const python=path.join(f.root,'.venv','Scripts');await fs.mkdir(python,{recursive:true});await fs.writeFile(path.join(python,'python.exe'),'fixture executable; never executed');await fs.writeFile(path.join(f.root,'.venv','pyvenv.cfg'),'fixture environment; never executed');
 const pytest=path.join(f.root,'.venv','Lib','site-packages','pytest');await fs.mkdir(pytest,{recursive:true});await fs.writeFile(path.join(pytest,'__init__.py'),"__version__ = '9.0.0'");
 const result=await inspectLabEnvironment(f.root);
 assert.deepEqual(result.runners.filter(r=>r.installed).map(r=>[r.id,r.state]).sort(),[['jest','compatible'],['playwright','compatible'],['pytest','compatible'],['vitest','compatible']]);
 assert.equal(result.host.state,'unverified');assert(result.runners.every(r=>r.detection.includes('not yet verified')||r.detection.includes('not invoked')));
 const commands={playwright:['test','--reporter=json','--workers=1'],vitest:['run','--reporter=json'],jest:['--runInBand','--json']};
 for(const [id,args] of Object.entries(commands))assert.deepEqual(runnerCommand({id,entry:path.join(f.root,'fixture.js')},path.join(f.root,'out.json')).args.slice(1,id==='playwright'?4:3),args);
 assert.deepEqual(runnerCommand({id:'pytest',entry:'fixture-python'},path.join(f.root,'out.xml')).args,['-m','pytest','--junitxml='+path.join(f.root,'out.xml'),'-q']);
 const reports={
  playwright:JSON.stringify({suites:[{specs:[{title:'fixture assertion',tests:[{results:[{status:'passed'}]}]}]}]}),
  vitest:JSON.stringify({testResults:[{assertionResults:[{title:'fixture assertion',status:'passed'}]}]}),
  jest:JSON.stringify({testResults:[{assertionResults:[{title:'fixture assertion',status:'passed'}]}]}),
  pytest:'<testsuites><testsuite><testcase name="fixture assertion"/></testsuite></testsuites>'
 };
 for(const [id,text] of Object.entries(reports))assert.equal(parseLabResult(id,text).state,'passed');
});
test('execution: declared missing, unsupported and unknown versions produce actionable states without running scripts',async t=>{
 const f=await fixture(t),marker=path.join(f.root,'detector-script-ran');
 await fs.writeFile(path.join(f.root,'package.json'),JSON.stringify({dependencies:{'@playwright/test':'^1.0.0',cypress:'^14.0.0'},scripts:{postinstall:`require('node:fs').writeFileSync(${JSON.stringify(marker)},'ran')`}}));
 await fs.rm(path.join(f.root,'node_modules','jest'),{recursive:true,force:true});
 await fs.mkdir(path.join(f.root,'node_modules','vitest'),{recursive:true});
 await fs.writeFile(path.join(f.root,'node_modules','vitest','package.json'),JSON.stringify({name:'vitest',version:'5.0.0'}));
 await fs.writeFile(path.join(f.root,'node_modules','vitest','vitest.mjs'),'never executed');
 const report=await inspectLabEnvironment(f.root),playwright=report.runners.find(r=>r.id==='playwright'),vitest=report.runners.find(r=>r.id==='vitest'),cypress=report.runners.find(r=>r.id==='cypress');
 assert.equal(playwright.state,'detected');assert.match(playwright.message,/Restore dependencies/);
 assert.equal(vitest.state,'unsupported');assert.match(vitest.message,/supported adapter range/);
 assert.equal(cypress.state,'unsupported');assert.match(cypress.message,/no fixed adapter/);
 assert(!report.runners.some(r=>r.id==='jest'));await assert.rejects(fs.access(marker));
 await fs.writeFile(path.join(f.root,'node_modules','vitest','package.json'),JSON.stringify({name:'vitest',version:'unknown-build'}));
 assert.equal((await inspectLabEnvironment(f.root)).runners.find(r=>r.id==='vitest').state,'unverified');
});
test('execution: unsupported and unverified adapter versions cannot start a child process',async t=>{
 const f=await fixture(t);await fs.writeFile(path.join(f.root,'node_modules','jest','package.json'),JSON.stringify({name:'jest',version:'31.0.0'}));let launched=false;
 await assert.rejects(executeLabRunner(f.root,'jest',{spawnProcess:()=>{launched=true;}}),/outside the supported adapter range/);assert.equal(launched,false);
 await fs.writeFile(path.join(f.root,'node_modules','jest','package.json'),JSON.stringify({name:'jest',version:'fixture'}));
 await assert.rejects(executeLabRunner(f.root,'jest',{spawnProcess:()=>{launched=true;}}),/Version metadata is missing/);assert.equal(launched,false);
});
test('execution: the local detect action returns scoped compatibility and host uncertainty',async t=>{
 const f=await fixture(t),result=await f.call('detect'),jest=result.runners.find(r=>r.id==='jest');
 assert.equal(jest.state,'compatible');assert.equal(jest.installed,true);assert.match(jest.message,/Actual framework execution.*unverified/);
 assert.equal(result.host.state,'unverified');assert(result.diagnostics.every(d=>['detected','unsupported','unverified'].includes(d.status)));
});
test('execution: changed approved CLI and forged package metadata cannot launch',async t=>{
 const f=await fixture(t),runner=(await detectLabRunners(f.root))[0];await fs.appendFile(f.entry,'\n// replaced after approval');let launched=false;
 await assert.rejects(executeLabRunner(f.root,'jest',{expectedIdentity:runner.identity,spawnProcess:()=>{launched=true;}}),/changed after approval/);assert.equal(launched,false);
 await fs.writeFile(path.join(f.root,'node_modules','jest','package.json'),JSON.stringify({name:'other-package',version:'1'}));assert.deepEqual(await detectLabRunners(f.root),[]);
});
test('execution: real subprocess captures both streams, masks split credentials and does not inherit arbitrary secrets',async t=>{
 const f=await fixture(t,`process.stdout.write('token=');setTimeout(()=>{process.stdout.write('dummy-secret\\n');process.stderr.write('password=another-secret\\n');if(process.env.ECHODROP_EXECUTION_TEST_SECRET)process.exit(9);${report}},30);`);
 process.env.ECHODROP_EXECUTION_TEST_SECRET='test-only';t.after(()=>{delete process.env.ECHODROP_EXECUTION_TEST_SECRET;});
 const result=await executeLabRunner(f.root,'jest');assert.equal(result.state,'passed');assert.match(result.stdout,/REDACTED/);assert.match(result.stderr,/REDACTED/);assert(!result.stdout.includes('dummy-secret'));assert(!result.stderr.includes('another-secret'));assert.equal(result.exitCode,0);
 assert(!redactRunnerOutput('{"token":"quoted-value"}\n-----BEGIN PRIVATE KEY-----\ntruncated-key').includes('quoted-value'));assert(!redactRunnerOutput('-----BEGIN PRIVATE KEY-----\ntruncated-key').includes('truncated-key'));
});
test('execution: invalid report retains diagnostics and nonzero exit cannot pass',async t=>{
 const f=await fixture(t,`process.stderr.write('diagnostic reason');`);const missing=await executeLabRunner(f.root,'jest');assert.equal(missing.state,'blocked');assert.equal(missing.stderr,'diagnostic reason');
 await fs.writeFile(f.entry,report+'process.exitCode=4;');const nonzero=await executeLabRunner(f.root,'jest');assert.equal(nonzero.state,'blocked');assert.equal(nonzero.exitCode,4);assert.equal(nonzero.tests[0].state,'passed');
});
test('execution: actual long-running child is cancelled; pre-cancelled request never spawns',async t=>{
 const f=await fixture(t,'setInterval(()=>{},1000);'),controller=new AbortController();let timer;
 const result=await executeLabRunner(f.root,'jest',{signal:controller.signal,onStart:()=>{timer=setTimeout(()=>controller.abort(),150);}});clearTimeout(timer);assert.equal(result.state,'cancelled');
 const noSpawn=await executeLabRunner(f.root,'jest',{signal:controller.signal,spawnProcess:()=>{throw Error('must not spawn');}});assert.equal(noSpawn.state,'cancelled');
});
test('execution: timeout and output overflow produce bounded blocked results',async t=>{
 const f=await fixture(t,`process.stdout.write('started');setInterval(()=>{},1000);`);const timed=await executeLabRunner(f.root,'jest',{timeoutMs:1000});assert.equal(timed.state,'blocked');assert.match(timed.reason,/time limit/);assert.match(timed.stdout,/started/);
 await fs.writeFile(f.entry,`process.stdout.write('x'.repeat(5*1024*1024));`);const huge=await executeLabRunner(f.root,'jest');assert.equal(huge.state,'blocked');assert(huge.stdout.length<=65536);assert.equal(huge.outputTruncated,true);
});
test('execution: native decline and build revision changes while approval is open create no run',async t=>{
 const f=await fixture(t);f.setPrompt(async()=>({response:0}));await assert.rejects(f.call('execute',{framework:'jest',buildId:f.build.id}),/not authorized/);assert.equal((await f.read()).runs.length,0);
 f.setPrompt(async()=>{await f.store.handle(null,{version:1,action:'testing-mutate',projectId:f.projectId,operation:{id:randomUUID(),kind:'revise',recordId:f.build.id,baseVersion:1,authorityRevision:'a'.repeat(64),fields:{...f.build.fields,version:'next'}}});return {response:1};});
 await assert.rejects(f.call('execute',{framework:'jest',buildId:f.build.id}),/changed during approval/);assert.equal((await f.read()).runs.length,0);
});
test('execution: end-to-end native approved run, private output review, restart and explicit scope sharing',async t=>{
 const f=await fixture(t,`console.log('private diagnostic');console.error('token=dummy-secret');${report}`);let detail='';f.setPrompt(async(_parent,opts)=>{detail=opts?.detail??'';return {response:1};});
 const start=await f.call('execute',{framework:'jest',buildId:f.build.id,keepOutput:true,timeoutMs:5000});assert.equal(start.status,'running');assert.match(detail,/privately on this host for seven days/);const run=await f.settled(start.runId);assert.equal(run.state,'passed');assert.equal(run.runnerEvidence.outputStatus,'private');assert.equal((await f.read()).artifacts.length,0);assert(!JSON.stringify(await f.read()).includes('private diagnostic'));assert.equal(run.provenance.observedEnvironment.deviceClass,'unknown; physical/emulator not established');
 const id=run.runnerEvidence.outputId,candidate=await f.call('preview-evidence',{id});assert.match(candidate.text,/private diagnostic/);assert(!candidate.text.includes('dummy-secret'));
 const copy=await f.call('store-evidence',{token:candidate.token,label:'Reviewed diagnostics',days:1,redactedText:'Reviewed diagnostic without private details'});await f.call('share-evidence',{id:copy.id});assert.equal((await f.read()).artifacts.length,1);assert.equal((await f.read()).artifacts[0].id,copy.id);
 await f.controller.close();f.restart();const restarted=createTestingLabController(f.options);t.after(()=>restarted.close());assert.equal((await f.read()).runs[0].state,'passed');assert.match((await restarted.run(f.projectId,'preview-evidence',{target:f.target,value:{id}})).text,/private diagnostic/);
 await assert.rejects(restarted.run(f.projectId,'preview-evidence',{target:{...f.target,contextId:f.contextId},value:{id}}),/unavailable/);
 const bytes=await fs.readFile(path.join(f.root,'testing-evidence','index.json'),'utf8');assert(!bytes.includes('private diagnostic'));
});
test('execution: independently authorized local runner can link a bug retest and verify the submitted build',async t=>{
 const f=await fixture(t),fixed=await f.create('build',{version:'2'}),scenario=await f.create('case',{title:'fixture assertion',steps:['Run the focused check'],expected:'It passes'}),suite=await f.create('suite',{title:'Focused retest',caseIds:[scenario.id]});
 const bug=await f.create('bug',{buildId:f.build.id,steps:['Reproduce the reported failure']});
 const act=async(actor,record,value)=>{const view=await f.read(actor);return f.store.handle(actor,{version:1,action:'testing-mutate',projectId:f.projectId,operation:{id:randomUUID(),kind:'bug-action',recordId:record.id,baseVersion:record.version,authorityRevision:view.authorityRevision,value}});};
 let current=(await act(null,bug,{action:'triage'})).records.find(r=>r.id===bug.id);
 current=(await act(null,current,{action:'assign',assignee:f.peer})).records.find(r=>r.id===bug.id);
 current=(await act(f.peer,current,{action:'submit-fix',buildId:fixed.id})).records.find(r=>r.id===bug.id);
 current=(await act(null,current,{action:'request-retest'})).records.find(r=>r.id===bug.id);
 let approval='',approvalCount=0;f.setPrompt(async(_parent,opts)=>{approval=opts?.detail??'';approvalCount++;return {response:1};});
 const start=await f.call('execute',{framework:'jest',buildId:fixed.id,suiteId:suite.id,bugId:current.id,timeoutMs:5000}),run=await f.settled(start.runId);
 assert.match(approval,new RegExp(`Linked bug retest: ${current.id}`));assert.match(approval,/verification remains a separate action/);
 assert.equal(run.state,'passed');assert.equal(run.bugId,current.id);assert.equal(run.caseResults[0].state,'passed');
 const file=path.join(f.root,'retest.json');
 await fs.writeFile(file,JSON.stringify({testResults:[{assertionResults:[{title:'fixture assertion',status:'passed'}]}]}));
 f.options.dialog.showOpenDialog=async()=>({filePaths:[file]});
 const alias=(await f.call('import',{framework:'jest',buildId:fixed.id,suiteId:suite.id})).runs.at(-1);
 assert.equal(alias.provenance.retestBugId,bug.id);
 await assert.rejects(act(f.peer,current,{action:'verify',runId:alias.id}),/independent authorized tester/);
 current=(await act(null,current,{action:'verify',runId:alias.id})).records.find(r=>r.id===bug.id);assert.equal(current.status,'verified');assert.equal(current.verifiedRunId,run.id);
 current=(await act(null,current,{action:'reopen'})).records.find(r=>r.id===bug.id);
 current=(await act(f.peer,current,{action:'submit-fix',buildId:fixed.id})).records.find(r=>r.id===bug.id);
 current=(await act(null,current,{action:'request-retest'})).records.find(r=>r.id===bug.id);
 assert.notEqual(current.retestRequestId,run.retestRequestId);
 await assert.rejects(act(null,current,{action:'verify',runId:alias.id}),/independent authorized tester/);
 let selfFix=await f.create('bug',{buildId:f.build.id,steps:['Reproduce another failure']});
 selfFix=(await act(null,selfFix,{action:'triage'})).records.find(r=>r.id===selfFix.id);
 selfFix=(await act(null,selfFix,{action:'assign',assignee:f.owner})).records.find(r=>r.id===selfFix.id);
 selfFix=(await act(null,selfFix,{action:'submit-fix',buildId:fixed.id})).records.find(r=>r.id===selfFix.id);
 selfFix=(await act(null,selfFix,{action:'request-retest'})).records.find(r=>r.id===selfFix.id);
 await assert.rejects(f.call('execute',{framework:'jest',buildId:fixed.id,bugId:selfFix.id}),/independent tester/);assert.equal(approvalCount,2);
});
test('execution: no output is retained by default and remote callers cannot read private output or execute',async t=>{
 const f=await fixture(t,`console.log('not-retained');${report}`),start=await f.call('execute',{framework:'jest',buildId:f.build.id});const run=await f.settled(start.runId);assert.equal(run.runnerEvidence.outputStatus,'not-retained');assert.deepEqual(await f.call('evidence-list'),[]);
 const target={mode:'remote',projectId:f.projectId,fingerprint:Array(32).fill('AA').join(':'),host:'127.0.0.1',port:1234};
 for(const action of ['execute','preview-evidence','execution-status'])await assert.rejects(f.controller.run(f.projectId,action,{target,value:{framework:'jest',buildId:f.build.id}}),/hosting desktop/);
});
test('execution: stale authority atomically blocks result while retaining original test evidence',async t=>{
 const f=await fixture(t),id=randomUUID();await f.mutate('runner-start',id,{buildId:f.build.id,environment:'local fixture',provenance:{method:'local-runner'}},undefined,true);f.changeAuthority();
 const value={state:'passed',caseResults:[{title:'fixture',state:'passed'}],runnerEvidence:{exitCode:0}};await f.mutate('runner-result',id,value,undefined,true);const run=(await f.read()).runs[0];assert.equal(run.state,'blocked');assert.equal(run.runnerResults[0].state,'passed');assert.match(run.runnerEvidence.reason,/Authority/);f.restart();assert.equal((await f.read()).runs[0].state,'blocked');
 await assert.rejects(f.mutate('runner-result',id,value,undefined,true),/unavailable/);
});
test('execution: empty success and revised build cannot become valid passes; public runner mutation rejected',async t=>{
 const f=await fixture(t),id=randomUUID();await assert.rejects(f.mutate('runner-start',id,{buildId:f.build.id}),/Unsupported/);
 await f.mutate('runner-start',id,{buildId:f.build.id,environment:'local fixture',provenance:{method:'local-runner'}},undefined,true);await f.mutate('runner-result',id,{state:'passed',caseResults:[]},undefined,true);assert.equal((await f.read()).runs[0].state,'blocked');
 const second=randomUUID();await f.mutate('runner-start',second,{buildId:f.build.id,environment:'local fixture',provenance:{method:'local-runner'}},undefined,true);
 await f.store.handle(null,{version:1,action:'testing-mutate',projectId:f.projectId,operation:{id:randomUUID(),kind:'revise',recordId:f.build.id,baseVersion:1,authorityRevision:'a'.repeat(64),fields:{...f.build.fields,version:'next'}}});
 await f.mutate('runner-result',second,{state:'passed',caseResults:[{title:'fixture',state:'passed'}]},undefined,true);assert.equal((await f.read()).runs[1].state,'blocked');
});
test('execution: result persistence failure is exposed instead of pretending success',async t=>{
 const f=await fixture(t);const original=f.store.internal;f.store.internal=q=>q.operation.kind==='runner-result'?Promise.reject(Error('test storage failure')):original(q);
 const start=await f.call('execute',{framework:'jest',buildId:f.build.id});const deadline=Date.now()+15000;let status;do{status=await f.call('execution-status');if(status.state==='result-unavailable')break;await new Promise(r=>setTimeout(r,25));}while(Date.now()<deadline);
 assert.equal(status.state,'result-unavailable');assert.equal(status.runId,start.runId);assert.equal((await f.read()).runs[0].state,'running');f.restart();assert.equal((await f.read()).runs[0].state,'interrupted');
});

test('provenance: report import binds to the recorded execution, rejects replay and different builds, and preserves native approval',async t=>{
 const f=await fixture(t);
 const run=await f.settled((await f.call('execute',{buildId:f.build.id,framework:'jest'})).runId);
 assert.equal(run.state,'passed');
 const file=path.join(f.root,'incoming.json');
 await fs.writeFile(file,JSON.stringify({testResults:[{assertionResults:[{title:'fixture assertion',status:'passed'}]}]}));
 f.options.dialog.showOpenDialog=async()=>({filePaths:[file]});
 const other=await f.create('build',{version:'other'});
 await assert.rejects(f.call('import',{framework:'jest',buildId:other.id}),/differently scoped/);
 f.setPrompt(async()=>({response:0}));
 await assert.rejects(f.call('import',{framework:'jest',buildId:f.build.id}),/declined/);
 f.setPrompt(async()=>({response:1}));
 const input={framework:'jest',buildId:f.build.id};
 const imported=(await f.call('import',input)).runs.at(-1);
 assert.equal(imported.provenance.originRunId,run.id);
 assert.equal(imported.provenance.executorId,run.actorId);
 await assert.rejects(f.call('import',input),/already been imported/);
 await fs.writeFile(file,JSON.stringify({testResults:[{assertionResults:[{title:'different',status:'passed'}]}]}));
 const claim=await f.call('import',{...input,buildId:other.id});
 assert.equal(claim.runs.at(-1).provenance.originRunId,null);
 assert.equal(claim.readiness.find(r=>r.buildId===other.id).coverage.length,0);
});

test('provenance: binds registered artifact bytes to a Git commit and refuses substituted bytes',async t=>{
 const {sourceArtifacts}=await import('./testing-lab-provenance.mjs');
 const {execFileSync}=await import('node:child_process');
 const {createHash}=await import('node:crypto');
 const f=await fixture(t),git=(...args)=>execFileSync('git',['-C',f.root,...args],{encoding:'utf8'}).trim();
 git('init','-q');await fs.writeFile(path.join(f.root,'app.bin'),'approved');git('add','app.bin');
 git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','-qm','fixture');
 const id=randomUUID(),commit=git('rev-parse','HEAD'),build={fields:{source:commit,artifactIds:[id]}};
 const artifact={id,name:'app.bin',shared:true,size:8,expiresAt:Date.now()+60000,sha256:createHash('sha256').update('approved').digest('hex')};
 assert.equal((await sourceArtifacts(f.root,build,[artifact])).commit,commit);
 await f.mutate('artifact-add',id,artifact,undefined,true);
 const registered=await f.create('build',{source:commit,artifactIds:[id]});
 const risk=view=>view.readiness.find(b=>b.buildId===registered.id).risks.some(r=>r.code==='build-artifact-unverified');
 assert.equal(risk(await f.read()),true);
 const executed=await f.settled((await f.call('execute',{framework:'jest',buildId:registered.id})).runId);
 assert.equal(executed.provenance.sourceArtifacts.artifacts[0].sha256,artifact.sha256);
 assert.equal(risk(await f.read()),false);
 await f.mutate('artifact-purge',id,{id},undefined,true);
 assert.equal(risk(await f.read()),true);
 await assert.rejects(sourceArtifacts(f.root,build,[{...artifact,sha256:'0'.repeat(64)}]),/digest mismatch/);
});

test('peer provenance: native review and host authorization bind the sender and reject tampering and replay',async t=>{
 const f=await fixture(t),file=path.join(f.root,'peer.json');
 const text=JSON.stringify({testResults:[{assertionResults:[{title:'observed',status:'passed'}]}]});
 await fs.writeFile(file,text);
 const target={mode:'remote',host:'127.0.0.1',port:1234,fingerprint:Array(32).fill('AA').join(':'),projectId:f.projectId};
 let submission;
 const peerController=createTestingLabController({...f.options,dialog:{...f.options.dialog,showOpenDialog:async()=>({filePaths:[file]})},service:async()=>({query:async(_fp,_host,_port,q)=>{
  if(q.action==='testing-mutate')submission=q;
  return f.store.handle(f.peer,q);
 }})});
 t.after(()=>peerController.close());
 const submit=()=>peerController.run(f.projectId,'peer-report',{target,value:{framework:'jest',buildId:f.build.id}});
 f.setPrompt(async()=>({response:0}));
 await assert.rejects(submit(),/declined/);assert.equal(submission,undefined);
 f.setPrompt(async()=>({response:1}));
 const view=await submit(),claim=view.runs.at(-1);
 assert.equal(claim.actorId,f.peer);assert.equal(claim.provenance.submitterFingerprint,f.peer);
 assert.equal(claim.provenance.verification,'unverified');assert.equal(view.readiness[0].coverage.length,0);
 assert.equal((await f.store.handle(f.peer,submission)).replayed,true);
 const changed=overrides=>({...submission,operation:{...submission.operation,id:randomUUID(),recordId:randomUUID(),value:{...submission.operation.value,...overrides}}});
 await assert.rejects(f.store.handle(f.peer,changed({})),/already been imported/);
 await assert.rejects(f.store.handle(f.peer,changed({reportSha256:'0'.repeat(64)})),/integrity mismatch/);
 await assert.rejects(f.store.handle(f.peer,changed({buildVersion:42})),/stale/);
 await assert.rejects(f.store.handle(null,changed({})),/Authenticated contributing peer/);
 const rerun={buildId:f.build.id,framework:'jest',reportId:claim.id};
 const other=await f.create('build',{version:'substitution'});
 await assert.rejects(f.call('execute',{...rerun,buildId:other.id}),/Independent retest requires/);
 f.setPrompt(async()=>({response:0}));await assert.rejects(f.call('execute',rerun),/not authorized/);
 f.setPrompt(async()=>({response:1}));
 const verified=await f.settled((await f.call('execute',rerun)).runId);
 assert.equal(verified.reportId,claim.id);assert.equal(verified.actorId,f.owner);
 assert.equal(verified.runnerEvidence.peerReportComparison,'differs');
 assert.equal((await f.read()).runs.find(r=>r.id===claim.id).provenance.verification,'unverified');
 f.setWrite(false);await assert.rejects(f.store.handle(f.peer,changed({})),/contributor access/);
});

test('generated artifact: approved committed build, vault round trip and execution of registered bytes',async t=>{
 const f=await fixture(t),{execFileSync}=await import('node:child_process'),{createHash}=await import('node:crypto');
 const git=(...args)=>execFileSync('git',['-C',f.root,...args],{encoding:'utf8'}).trim();
 const source='(module (func (export "scale") (param i32) (result i32) local.get 0 i32.const -7 i32.mul))';
 git('init','-q');await fs.writeFile(path.join(f.root,'module.wat'),source);git('add','module.wat');
 git('-c','user.name=Fixture','-c','user.email=test@example.invalid','-c','commit.gpgsign=false','commit','-qm','source');
 const build=await f.create('build',{source:git('rev-parse','HEAD')}),buildId=build.id;
 await fs.writeFile(path.join(f.root,'module.wat'),'uncommitted and unsupported');
 f.setPrompt(async()=>({response:0}));
 await assert.rejects(f.call('build-module',{buildId}),/declined/);
 assert.deepEqual(await f.call('evidence-list'),[]);
 f.setPrompt(async()=>({response:1}));
 const artifact=await f.call('build-module',{buildId});
 assert.equal(artifact.buildManifest.sourceSha256,createHash('sha256').update(source).digest('hex'));
 assert.equal(artifact.buildManifest.artifactSha256,artifact.sha256);assert.match(artifact.buildManifest.buildSha256,/^[a-f0-9]{64}$/);
 assert.equal((await f.read()).artifacts.length,0);
 await f.call('share-evidence',{id:artifact.id});
 const revise=async ids=>{
  const b=(await f.read()).records.find(r=>r.id===buildId);
  return f.store.handle(null,{version:1,action:'testing-mutate',projectId:f.projectId,operation:{id:randomUUID(),kind:'revise',recordId:buildId,baseVersion:b.version,authorityRevision:'a'.repeat(64),fields:{...b.fields,artifactIds:ids}}});
 };
 await revise([artifact.id]);
 const vector={buildId,artifactId:artifact.id,input:6,expected:-42};
 const risk=view=>view.readiness.find(r=>r.buildId===buildId).risks.map(r=>r.code);
 assert(risk(await f.read()).includes('artifact-execution-unverified'));
 f.setPrompt(async()=>({response:0}));await assert.rejects(f.call('verify-module',vector),/declined/);
 f.setPrompt(async()=>({response:1}));
 let view=await f.call('verify-module',{...vector,expected:0});
 assert.equal(view.runs.at(-1).state,'failed');assert(risk(view).includes('artifact-execution-unverified'));
 view=await f.call('verify-module',vector);
 const observed=view.runs.at(-1).runnerEvidence.artifactExecution;
 assert.equal(observed.actual,-42);assert.equal(observed.sha256,artifact.sha256);
 assert(!risk(view).includes('build-artifact-unverified'));assert(!risk(view).includes('artifact-execution-unverified'));
 f.restart();assert.equal((await f.read()).runs.at(-1).runnerEvidence.artifactExecution.actual,-42);
 const altered=path.join(f.root,'substitute.wasm');await fs.writeFile(altered,Buffer.from([0,97,115,109,1,0,0,0]));
 f.options.dialog.showOpenDialog=async()=>({filePaths:[altered]});
 const candidate=await f.call('prepare-evidence'),sub=await f.call('store-evidence',{token:candidate.token,label:'other.wasm',days:1});
 await f.call('share-evidence',{id:sub.id});await revise([sub.id]);
 await assert.rejects(f.call('verify-module',{...vector,artifactId:sub.id}),/differs/);
 assert(risk(await f.read()).includes('artifact-execution-unverified'));
 f.setPrompt(async()=>{f.changeAuthority();return {response:1};});
 await assert.rejects(f.call('build-module',{buildId}),/authority changed/);
});

test('generated artifact: fixed assembler rejects unsupported programs, invalid stacks and test vectors',async()=>{
 const {assemble,exerciseArtifact}=await import('./testing-lab-wasm.mjs');
 const input=code=>({source:Buffer.from('(module (func (export "f") (param i32) (result i32) '+code+'))')});
 for(const code of ['loop','call 0','local.get 1','i32.add','i32.const 2147483648'])assert.throws(()=>assemble(input(code)));
 const output=assemble(input('local.get 0 i32.const -2147483648 i32.sub'));
 assert.equal(exerciseArtifact(output.bytes,output,-2147483648,0).state,'passed');
 assert.throws(()=>exerciseArtifact(output.bytes,output,0.25,0),/i32/);
});
