import assert from 'node:assert/strict';
import {test} from 'node:test';

import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile,mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {launch,until} from './chrome-test-helper.mjs';

test('browser environment imports, guidance, scoped persistence and redacted export', {timeout:90000},async t=>{
 const root=new URL('../../../',import.meta.url);
 const server=createServer(async(req,res)=>{
  const path=req.url.slice(1)||'index.html';
  const source=/^(apps\/web\/src\/browser-(environment|workspace)|packages\/core\/[\w-]+)\.mjs$/.test(path);
  if(!source&&!/^(index\.html|sw\.js|workspace[\w.-]*|assets\/[\w.-]+)$/.test(path)){res.writeHead(404).end();return;}
  try{const bytes=await readFile(new URL(source?path:'apps/web/dist/'+path,root));
   res.setHeader('Content-Type',path.endsWith('html')?'text/html':path.endsWith('css')?'text/css':path.endsWith('woff2')?'font/woff2':path.endsWith('webmanifest')?'application/manifest+json':path.endsWith('svg')?'image/svg+xml':'text/javascript');res.end(bytes);
  }catch{res.writeHead(404).end();}
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+'/';


 await using profile=await mkdtempDisposable(join(tmpdir(),'echo-rescue-'));
 await using downloaded=await mkdtempDisposable(join(tmpdir(),'echo-report-'));
 let page=await launch(profile.path,url);
 const ev=code=>page.evaluate(code),j=JSON.stringify;
 const connect=async()=>{
  await until(()=>ev("document.body?.textContent.includes('Browser workspace')"));
  await ev("(async()=>{Object.assign(window,await import('/apps/web/src/browser-workspace.mjs'),await import('/apps/web/src/browser-environment.mjs'));})()");
 };
 const manifest={engines:{node:'>=20 <23'},packageManager:'npm@10.9.0',scripts:{build:'window.executedPayload=true',start:'password=private-marker'},dependencies:{react:'^19.0.0',alias:'https://token:private-marker@example.test/repo','ghp_private-marker':'2.0.0'}};
 const inputs=[['package.json',j(manifest)],['build-private-marker.log','npm error ERESOLVE\nAuthorization: Bearer private-marker\n-----BEGIN PRIVATE KEY-----\nprivate-marker'],['.env.example','CI=true\nPASSWORD=private-marker\nNODE_ENV=production'],['.node-version','22.1.0'],['package-lock.json','{"secret":"private-marker"}']];
 try{
  await connect();
  const create=name=>ev('browserWorkspace.create('+j({name,type:'Personal Project',origin:'new'})+')');
  const p=(await create('Build diagnostics')).id,other=(await create('Other')).id;
  const ctx=(await ev('browserWorkspace.saveContext('+j(p)+',"Env scope","Build details")')).id;
  await page.command('Page.navigate',{url:url+'#'+p});await page.command('Page.reload');await connect();
  await until(()=>ev("Array.from(document.querySelectorAll('summary')).some(s=>s.textContent==='Environment Rescue and Build Guidance')"));
  await ev("Array.from(document.querySelectorAll('summary')).find(s=>s.textContent==='Environment Rescue and Build Guidance').click()");
  await until(()=>ev("document.querySelector('input[name=files]')?.matches(':enabled')"));
  await ev("(()=>{const f=document.querySelector('input[name=files]'),dt=new DataTransfer();for(const [n,v] of "+j(inputs)+")dt.items.add(new File([v],n));f.files=dt.files;f.form.elements.node.value='20.0.0';f.form.requestSubmit()})()");
  await until(()=>ev("document.body.textContent.includes('Save reviewed snapshot')"));
  assert.equal((await ev('environmentView('+j(p)+')')).records.length,0);
  await ev("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Save reviewed snapshot').click()");
  await until(()=>ev("document.body.textContent.includes('Log signature detected: ERESOLVE')"));
  const first=(await ev('environmentView('+j(p)+')')).records[0];
  const a=first.snapshot;assert.equal(a.config.nodeRequirement,'>=20 <23');assert.equal(a.nodeFile,'22.1.0');assert.equal(a.node,'20.0.0');assert.equal(a.config.CI,'true');
  assert.equal(a.dependencies.find(d=>d.name==='alias').required,'redacted');assert.equal(a.locks[0].sha256.length,64);
  assert.deepEqual(a.signals,['ERESOLVE']);assert.doesNotMatch(j(a),/private-marker|executedPayload|BEGIN PRIVATE KEY/);assert.equal(await ev('window.executedPayload===undefined'),true);
  const prepare=(inputs,consent=true)=>'prepareEnvironment('+j(inputs)+'.map(([n,b])=>new File([b],n)),{},'+consent+')';
  await assert.rejects(ev(prepare(inputs,false)),/Consent/);
  await assert.rejects(ev(prepare([['package.json','{']])),/syntax/);
  await assert.rejects(ev(prepare([['.env','TOKEN=private-marker']])),/Unsupported/);
  await assert.rejects(ev(prepare([['.nvmrc','curl private-marker']])),/numeric/);
  await assert.rejects(ev("prepareEnvironment([Object.assign(new File(['x'],'build.log'),{arrayBuffer:async()=>{throw new DOMException('private-marker','NotAllowedError')}})],{},true)"),/check permission/);
  const second=await ev(prepare([['package.json',j({...manifest,engines:{node:'>=24'},dependencies:{react:'^18.0.0'}})]]));
  await assert.rejects(ev('saveSnapshot('+j(p)+',undefined,'+j(second)+',false)'),/Review/);
  const b=(await ev('saveSnapshot('+j(p)+',undefined,'+j(second)+',true)')).records.at(-1);
  await ev('saveComparison('+j(p)+',undefined,'+j(first.id)+','+j(b.id)+')');
  assert.equal((await ev('environmentView('+j(other)+')')).records.length,0);
  assert.equal((await ev('environmentView('+j(p)+','+j(ctx)+')')).records.length,0);
  await assert.rejects(ev('exportReport('+j(other)+','+j(ctx)+')'),/access/);
  await assert.rejects(ev('saveComparison('+j(other)+',undefined,'+j(first.id)+','+j(b.id)+')'),/Invalid/);
  await page.close();page=await launch(profile.path,url+'#'+p);await connect();
  const report=await ev('exportReport('+j(p)+')');assert.equal(report.records.length,2);
  assert.deepEqual(report.comparisons[0].issues.find(i=>i.field==='react requirement'),{field:'react requirement',expected:'^19.0.0',observed:'^18.0.0',severity:'warning',guidance:'Reconcile manifest requirements before reinstalling.'});
  assert.ok(report.records[0].guidance.some(v=>v.includes('ERESOLVE')&&v.includes('peer dependency')));
  assert.doesNotMatch(j(report),/private-marker|executedPayload|BEGIN PRIVATE KEY/);
  const protectedRow=await ev("(async()=>{const db=await new Promise(ok=>{const r=indexedDB.open('echodrop-browser-workspace');r.onsuccess=()=>ok(r.result)});try{const row=await new Promise(ok=>{const r=db.transaction('workspace').objectStore('workspace').get('state');r.onsuccess=()=>ok(r.result)});return row.bytes instanceof ArrayBuffer&&!new TextDecoder().decode(row.bytes).includes('ERESOLVE');}finally{db.close()}})()");
  assert.equal(protectedRow,true);
  await page.command('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloaded.path});
  await ev("Array.from(document.querySelectorAll('summary')).find(s=>s.textContent==='Environment Rescue and Build Guidance').click()");
  await until(()=>ev("Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Export redacted scope report')"));
  await ev("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Export redacted scope report').click()");
  await until(async()=>{try{return JSON.parse(await readFile(join(downloaded.path,'echodrop-environment-report.json'),'utf8'));}catch{return false;}}).then(saved=>assert.deepEqual(saved,report));
  await ev("access(s=>{s.environments[0].records[0].snapshot.rawLog='private-marker'})");
  await assert.rejects(ev('exportReport('+j(p)+')'),/Invalid/);
 }finally{await page.close();}
});
