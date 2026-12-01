import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile,mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {launch,until} from './chrome-test-helper.mjs';

test('manual browser sessions, private evidence, fix history and recovery', {timeout:90000},async t=>{
 const root=new URL('../../../',import.meta.url);
 const server=createServer(async(req,res)=>{
  const path=req.url.slice(1)||'index.html';
  const source=/^(apps\/web\/src\/browser-(lab|workspace)|packages\/core\/[\w-]+)\.mjs$/.test(path);
  if(!source&&!/^(index\.html|sw\.js|workspace[\w.-]*|assets\/[\w.-]+)$/.test(path)){res.writeHead(404).end();return;}
  try{const bytes=await readFile(new URL(source?path:'apps/web/dist/'+path,root));
   res.setHeader('Content-Type',path.endsWith('html')?'text/html':path.endsWith('css')?'text/css':path.endsWith('woff2')?'font/woff2':path.endsWith('webmanifest')?'application/manifest+json':path.endsWith('svg')?'image/svg+xml':'text/javascript');res.end(bytes);
  }catch{res.writeHead(404).end();}
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+'/';
 await using profile=await mkdtempDisposable(join(tmpdir(),'echo-browser-lab-'));
 await using restoredProfile=await mkdtempDisposable(join(tmpdir(),'echo-restored-lab-'));
 let page=await launch(profile.path,url);
 const ev=code=>page.evaluate(code),j=JSON.stringify;
 const connect=async()=>{
  await until(()=>ev("document.body?.textContent.includes('Browser workspace')"));
  await ev("(async()=>{Object.assign(window,await import('/apps/web/src/browser-workspace.mjs'),await import('/apps/web/src/browser-lab.mjs'));window.w=browserWorkspace})()");
 };
 let project,context;
 const view=()=>ev('labView('+j(project)+','+j(context)+')');
 const action=async(name,data={},rev)=>ev('labAction('+[j(project),j(context),rev??(await view()).revision,j(name),j(data)].join(',')+')');
 try{
  await connect();const create=name=>ev('w.create('+j({name,type:'Personal Project',origin:'new'})+')');
  project=(await create('Browser QA')).id;const other=(await create('Other project')).id;
  context=(await ev('w.saveContext('+j(project)+',"Mobile","Phone tests")')).id;
  const otherContext=(await ev('w.saveContext('+j(project)+',"Desktop","Desktop tests")')).id;
  const original=(await action('build',{title:'Candidate',version:'1'})).records.at(-1).id;
  const fixed=(await action('build',{title:'Repair',version:'2'})).records.at(-1).id;
  const c=(await action('case',{title:'Reconnect',steps:['Disconnect','Reconnect'],expected:'Session returns'})).records.at(-1).id;
  const suite=(await action('suite',{title:'Connectivity',caseIds:[c]})).records.at(-1).id;
  const start={buildId:original,scenarioId:suite,environment:'Chrome on Windows'};
  let run=(await action('start',start)).runs.at(-1).id;
  await assert.rejects(action('finish',{runId:run}),/every step/);
  const first={runId:run,caseId:c,stepIndex:0,state:'passed',actual:'Offline indicator appeared'};
  await assert.rejects(action('step',{...first,evidence:'password=hiddenvalue'}),/credential/);
  await assert.rejects(action('step',{...first,evidence:'a'.repeat(8200)}),/oversized/);
  await assert.rejects(ev('labView('+j(other)+','+j(context)+')'),/access/);
  assert.equal((await ev('labView('+j(project)+')')).runs.length,0);
  await assert.rejects(ev('labAction('+j(project)+','+j(otherContext)+',0,"suite",{title:"Leak",caseIds:['+j(c)+']})'),/unavailable/);
  // Submit an actual observation through the built React UI.
  await page.command('Page.navigate',{url:url+'#'+project});await page.command('Page.reload');await until(()=>ev("document.body?.textContent.includes('Testing Lab')"));
  await ev("Array.from(document.querySelectorAll('summary')).find(s=>s.textContent==='Testing Lab').click()");
  await until(()=>ev("!!Array.from(document.querySelectorAll('label')).find(l=>l.textContent.startsWith('Testing scope'))?.querySelector('option:nth-child(2)')"));
  await ev("const scope=Array.from(document.querySelectorAll('label')).find(l=>l.textContent.startsWith('Testing scope')).querySelector('select');scope.value="+j(context)+";scope.dispatchEvent(new Event('change',{bubbles:true}));void 0");
  await until(()=>ev("!!document.querySelector('textarea[name=actual]')"));
  await ev("const form=document.querySelector('textarea[name=actual]').form;form.elements.actual.value='Offline indicator appeared';form.elements.state.value='passed';form.elements.evidence.value='Offline at step one';form.requestSubmit();void 0");
  await until(()=>ev("document.body.textContent.includes('Step 2')"));
  await page.close();page=await launch(profile.path,url+'#'+project);await connect();
  const pending=await view();assert.equal(pending.runs[0].state,'running');assert.equal(pending.runs[0].steps.length,1);
  assert.equal(pending.artifacts[0].sha256,createHash('sha256').update('Offline at step one').digest('hex'));
  await assert.rejects(action('step',first),/already recorded/);await assert.rejects(action('cancel',{runId:run},0),/changed/);
  await action('step',{...first,stepIndex:1,state:'failed',actual:'Reconnect timed out'});
  assert.equal((await action('finish',{runId:run,state:'passed'})).runs[0].state,'failed');
  const bug=(await action('report',{runId:run,title:'Reconnect timeout',description:'No session after reconnect'})).records.at(-1).id;
  for(const a of ['triage','assign'])await action(a,{id:bug});
  await assert.rejects(action('fix',{id:bug,buildId:original}),/separate fixed build/);
  await action('fix',{id:bug,buildId:fixed});await action('request-retest',{id:bug});
  for(const result of ['blocked','passed']){
   run=(await action('start',{...start,buildId:fixed,recheck:bug})).runs.at(-1).id;
   for(let i=0;i<2;i++)await action('step',{...first,runId:run,stepIndex:i,state:result,actual:result==='passed'?'Behavior matched':'Test network unavailable'});
   assert.equal((await action('finish',{runId:run})).runs.at(-1).state,result);
  }
  await assert.rejects(action('verify',{id:bug,runId:run}),/Unsupported/);
  assert.equal((await view()).records.at(-1).status,'retest-requested');
  await action('reopen',{id:bug});assert.equal((await view()).records.at(-1).history.at(-1).status,'reopened');
  const before=await view();await ev("window.origPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(){throw new DOMException('Full','QuotaExceededError')};void 0");
  await assert.rejects(action('build',{title:'Quota test'}),/quota/);await ev('IDBObjectStore.prototype.put=origPut;void 0');assert.deepEqual(await view(),before);
  const backup=await ev("w.exportBackup('manual lab recovery phrase').then(b=>b.arrayBuffer()).then(b=>Array.from(new Uint8Array(b)))");
  const restored=await launch(restoredProfile.path,url);
  try{
   await until(()=>restored.evaluate("document.body?.textContent.includes('Browser workspace')"));
   await restored.evaluate("(async()=>{const {browserWorkspace}=await import('/apps/web/src/browser-workspace.mjs');await browserWorkspace.importBackup(new Blob([new Uint8Array("+j(backup)+")]),'manual lab recovery phrase')})()");
   assert.deepEqual(await restored.evaluate("import('/apps/web/src/browser-lab.mjs').then(m=>m.labView("+j(project)+","+j(context)+"))"),before);
  }finally{await restored.close();}
  await ev("access(s=>{s.testingLab[0].artifacts[0].text='Xffline at step one'})");
  await assert.rejects(view(),/digest mismatch/);await assert.rejects(action('cancel',{runId:run},before.revision),/digest mismatch/);
  await assert.rejects(ev("w.exportBackup('test recovery password')"),/digest mismatch/);
 }finally{await page.close();await delay(300);}
});

