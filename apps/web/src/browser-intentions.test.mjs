import assert from 'node:assert/strict';
import {test} from 'node:test';

import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFile,mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {launch,until} from './chrome-test-helper.mjs';

test('browser intent decisions, audit, expiry, interruption and contract scope', {timeout:90000},async t=>{
 const root=new URL('../../../',import.meta.url);
 const server=createServer(async(req,res)=>{
  const path=req.url.slice(1)||'index.html';
  const source=/^(apps\/web\/src\/browser-(contracts|intentions|workspace)|packages\/core\/[\w-]+)\.mjs$/.test(path);
  if(!source&&!/^(index\.html|sw\.js|workspace[\w.-]*|assets\/[\w.-]+)$/.test(path)){res.writeHead(404).end();return;}
  try{const bytes=await readFile(new URL(source?path:'apps/web/dist/'+path,root));
   res.setHeader('Content-Type',path.endsWith('html')?'text/html':path.endsWith('css')?'text/css':path.endsWith('woff2')?'font/woff2':path.endsWith('webmanifest')?'application/manifest+json':path.endsWith('svg')?'image/svg+xml':'text/javascript');res.end(bytes);
  }catch{res.writeHead(404).end();}
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+'/';


 await using profile=await mkdtempDisposable(join(tmpdir(),'echo-intents-'));
 let page=await launch(profile.path,url);
 const ev=code=>page.evaluate(code),j=JSON.stringify;
 const connect=async()=>{
  await until(()=>ev("document.body?.textContent.includes('Browser workspace')"));
  await ev("(async()=>{Object.assign(window,await import('/apps/web/src/browser-workspace.mjs'),await import('/apps/web/src/browser-intentions.mjs'),await import('/apps/web/src/browser-contracts.mjs'))})()");
 };
 try{
  await connect();const create=name=>ev('browserWorkspace.create('+j({name,type:'Personal Project',origin:'new'})+')');
  const p=(await create('Intent project')).id,other=(await create('Other')).id;
  const ctx=(await ev('browserWorkspace.saveContext('+j(p)+',"API","Planning")')).id;
  const args=j(p)+','+j(ctx),root=j(p)+',undefined';
  await page.command('Page.navigate',{url:url+'#'+p});await page.command('Page.reload');await connect();
  await until(()=>ev("Array.from(document.querySelectorAll('summary')).some(x=>x.textContent==='Intent Guard')"));
  await ev("Array.from(document.querySelectorAll('summary')).find(x=>x.textContent==='Intent Guard').click()");
  await until(()=>ev("document.querySelector('textarea[name=modules]')?.matches(':enabled')"));
  await ev("(()=>{const f=document.querySelector('textarea[name=modules]').form;f.elements.description.value='Inspect parser';f.elements.modules.value='Parser';f.requestSubmit()})()");
  await until(()=>ev("document.body.textContent.includes('Resolve my intent')"));
  await ev("Array.from(document.querySelectorAll('button')).find(x=>x.textContent==='Resolve my intent').click()");
  await until(()=>ev("document.body.textContent.includes('resolved')"));
  const fields={description:'Review endpoint',paths:['Src/API'],modules:[],hours:1};
  const recordId=randomUUID();
  const action=(op,scope=args)=>ev('intentAction('+scope+','+j(op)+')');
  const view=(scope=args)=>ev('intentView('+scope+')');
  const declare={id:randomUUID(),recordId,baseVersion:0,kind:'create',fields};
  const mutation=(kind,baseVersion,extra={})=>({id:randomUUID(),recordId,baseVersion,kind,...extra});
  await assert.rejects(action({...declare,participantId:randomUUID()}),/fields/);
  await assert.rejects(action({...declare,fields:{...fields,paths:['../secrets']}}),/path/);
  let state=await action(declare);assert.deepEqual(state.records[0].paths,['src/api']);
  assert.equal((await action(declare)).history.length,1);
  await assert.rejects(action({...declare,fields:{...fields,hours:2}}),/already bound/);
  await assert.rejects(action(declare,root),/bound/);
  await assert.rejects(action({...declare,id:randomUUID()},root),/another scope/);
  await assert.rejects(action(mutation('approve',1)),/Unsupported/);
  await assert.rejects(action(mutation('accept',1)),/Unsupported/);
  await assert.rejects(action(mutation('coordinate',1,{text:'   '})),/note/);
  const note=mutation('coordinate',1,{text:'Owner inspected the schema.'});
  // Abort the actual IndexedDB transaction that would commit both note and receipt.
  await ev("window.putState=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v,k){if(k==='state')this.transaction.abort();return window.putState.call(this,v,k)};void 0");
  await assert.rejects(action(note));
  await ev("IDBObjectStore.prototype.put=window.putState;void 0");
  assert.equal((await view()).history.length,1);
  state=await action(note);assert.equal(state.records[0].notes[0].text,note.text);
  await assert.rejects(action(mutation('resolve',1)),/version conflict/);
  const races=await Promise.allSettled([action(mutation('resolve',2)),action(mutation('cancel',2))]);
  assert.equal(races.filter(r=>r.status==='fulfilled').length,1);
  await assert.rejects(action(mutation('coordinate',3,{text:'Late note'})),/no longer active/);
  const renewed=await action(mutation('revise',3,{fields:{...fields,description:'Recheck endpoint'}}));
  assert.equal(renewed.records[0].status,'active');
  const spec=j({openapi:'3.0.3',info:{title:'Linked API',version:'1'},paths:{'/test':{get:{responses:{200:{description:'ok'}}}}}});
  const link=scope=>ev('importContract('+scope+',"expected",'+j(spec)+','+j(recordId)+')');
  assert.equal((await link(args)).records[0].fields.intentionId,recordId);
  await assert.rejects(link(root),/Linked intention unavailable/);
  await assert.rejects(link(j(other)+','+j(ctx)),/access/);
  assert.equal((await view(j(other)+',undefined')).history.length,0);
  await ev("window.clock=Date.now;Date.now=()=>window.clock()+3600001;void 0");
  const expired=await view();assert.equal(expired.records[0].status,'stale');assert.equal(expired.history.at(-1).actor,null);
  await ev("Date.now=window.clock;void 0");
  await assert.rejects(action(mutation('resolve',5)),/no longer active/);
  await page.close();page=await launch(profile.path,url+'#'+p);await connect();
  assert.deepEqual(await view(),expired);assert.deepEqual(await action(note),expired);
  assert.equal((await ev('contractView('+args+')')).records[0].fields.intentionId,recordId);
  const renewedAgain=await action(mutation('revise',5,{fields}));assert.equal(renewedAgain.records[0].version,6);
  assert.equal((await action(mutation('cancel',6))).records[0].status,'cancelled');
  const project=(await ev('browserWorkspace.list()')).projects.find(x=>x.id===p);
  await ev('browserWorkspace.lifecycle('+j(p)+',"archive",'+j(project.updatedAt)+')');
  await assert.rejects(action(note),/Active project owner/);
  await ev('access(s=>{s.intentions.find(k=>k.contextId==='+j(ctx)+').events[0].actor=crypto.randomUUID()})');
  await assert.rejects(view(),/Invalid intent actor/);
  await assert.rejects(ev('contractView('+args+')'),/Invalid intent actor/);
 }finally{await page.close();}
});
