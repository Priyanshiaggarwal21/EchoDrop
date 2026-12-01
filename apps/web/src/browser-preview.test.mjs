import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile,mkdtempDisposable,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {launch,until} from './chrome-test-helper.mjs';

test('offline sandbox preview, asset resolution and scoped received-file access',{timeout:90000},async t=>{
 const root=new URL('../../../',import.meta.url);
 let online=true,hits=0;
 const server=createServer(async(req,res)=>{
  const path=req.url.slice(1)||'index.html';
  if(path.startsWith('beacon'))hits++;
  if(!online){res.writeHead(503).end();return;}
  const source=/^(apps\/web\/src\/browser-[\w-]+|packages\/(core|transfer)\/[\w-]+)\.(mjs|js)$/.test(path);
  if(!source&&!/^(index\.html|sw\.js|workspace[\w.-]*|assets\/[\w.-]+)$/.test(path)){res.writeHead(404).end();return;}
  try{
   let bytes=await readFile(new URL(source?path:'apps/web/dist/'+path,root));
   if(path.endsWith('browser-sha256.js'))bytes=Buffer.concat([bytes,Buffer.from('\nexport {sha256File};')]);
   res.setHeader('content-type',path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':path.endsWith('woff2')?'font/woff2':path.endsWith('.webmanifest')?'application/manifest+json':path.endsWith('.svg')?'image/svg+xml':'text/javascript');res.end(bytes);
  }catch{res.writeHead(404).end();}
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+'/';
 await using a=await mkdtempDisposable(join(tmpdir(),'omni-a-'));
 await using b=await mkdtempDisposable(join(tmpdir(),'omni-b-'));
 const pages=[];
 try {
  for(const profile of [a,b]){
   const page=await launch(profile.path,url);pages.push(page);
   await until(()=>page.evaluate('!!navigator.serviceWorker?.controller'));
   await page.evaluate("(async()=>{window.Pair=(await import('/apps/web/src/browser-pair.mjs')).BrowserPair;Object.assign(window,await import('/apps/web/src/browser-workspace.mjs'));await browserWorkspace.list()})()");
  }
  const host=s=>pages[0].evaluate(s),guest=s=>pages[1].evaluate(s),j=JSON.stringify;
  await host("browserWorkspace.create({name:'Scope',origin:'new',type:'Personal Project'}).then(p=>{window.project=p})");
  async function connect(){
   const o=await host('window.p?.close();window.p=new Pair();p.offer(project.id)');
   const a=await guest('window.p?.close();window.p=new Pair();p.answer('+j(o)+')');await host('p.accept('+j(a)+')');
   await until(()=>host('p.verified'));await until(()=>guest('p.verified'));
   await Promise.all([host('p.confirm(p.code)'),guest('p.confirm(p.code)')]);
   await until(()=>host('p.approved'));await until(()=>guest('p.approved'));
  }
  async function offer(file){
   await host('p.transfer().then(t=>t.offer('+file+'))');await until(()=>guest("p.omni?.phase==='incoming'"));
  }
  await connect();await offer("new File(['<h1>Received preview</h1>'],'peer.html')");
  await assert.rejects(guest('p.omni.previewFile(p.scope)'),/Verified file/);
  await guest('p.omni.consent()');await until(()=>guest("p.omni.phase==='complete'"));
  assert.equal(await guest("p.omni.previewFile(p.scope).then(f=>f.text())"),'<h1>Received preview</h1>');
  await assert.rejects(guest('p.omni.previewFile(crypto.randomUUID())'),/approved project/);
  await guest("p.omni.hashes[0]='0'.repeat(64)");await assert.rejects(guest('p.omni.previewFile(p.scope)'),/damaged/);
  await guest("pairingPolicy('revoke',p.peer.fingerprint)");await assert.rejects(guest('p.omni.previewFile(p.scope)'),/revoked/);
  const id=await host('project.id');await host('p.close()');
  await pages[0].command('Page.navigate',{url:url+'#'+id});
  online=false;
  await pages[0].command('Page.reload');
  await until(()=>host("document.body?.textContent.includes('LivePreview')"));
  await host("Array.from(document.querySelectorAll('summary')).find(s=>s.textContent==='LivePreview').click()");
  const click=text=>host("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==="+j(text)+").click()");
  const html='<html><head><link rel="stylesheet" href="../css/theme.css"><base href="'+url+'beacon/"><meta http-equiv="refresh" content="0;url='+url+'beacon"><link rel="preload" as="image" href="'+url+'beacon"></head><body><h1 id="sample">Offline document</h1><img id="pixel" src="../img/p.png"><img src="'+url+'beacon"><script>parent.attacked=true;fetch("/beacon")</script><iframe src="/beacon"></iframe><a href="/beacon" ping="/beacon">link</a><form action="/beacon"><input autofocus></form><svg onload="parent.attacked=true"></svg></body></html>';
  const css='@import url("'+url+'beacon"); #sample { color:rgb(12,34,56); background-image:url("../img/p.png"); } body {background-image:url("'+url+'beacon")}';
  const fixtures=[['demo/pages/index.html',html],['demo/css/theme.css',css]];
  await host("(()=>{const dt=new DataTransfer();function add(path,bytes){const f=new File([bytes],path.split('/').pop());Object.defineProperty(f,'webkitRelativePath',{value:path});dt.items.add(f);}for(const [path,data] of "+j(fixtures)+")add(path,data);add('demo/img/p.png',Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='),c=>c.charCodeAt(0)));const input=document.querySelector('input[webkitdirectory]');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await click('Start preview');
  const frameSelector='iframe[title="Static file preview"]';
  await until(async()=>{if(await host('!!document.querySelector('+j(frameSelector)+')'))return true;
   const msg=await host("Array.from(document.querySelectorAll('[role=status]')).map(e=>e.textContent).join(' ')");
   if(/invalid|failed|not a function|decode|not iterable/i.test(msg))throw Error(msg);return false;});
  assert.equal(await host('document.querySelector('+j(frameSelector)+').sandbox.value'),'');
  assert.equal(await host("(()=>{try{document.querySelector('iframe[title]').contentWindow.document;return false}catch{return true}})()"),true);
  const target=await until(async()=>(await pages[0].command('Target.getTargets',{filter:[{type:'iframe'}]})).targetInfos.find(t=>t.url==='about:srcdoc'));
  const {sessionId}=await pages[0].command('Target.attachToTarget',{targetId:target.targetId,flatten:true});
  const inspect=async expression=>(await pages[0].command('Runtime.evaluate',{expression,returnByValue:true},sessionId)).result.value;
  assert.equal(await inspect("self.origin"),'null');
  assert.equal(await inspect("(()=>{try{indexedDB.open('echodrop-browser-workspace');return false}catch{return true}})()"),true);
  assert.equal(await inspect("document.querySelector('#sample').textContent"),'Offline document');
  assert.equal(await inspect("getComputedStyle(document.querySelector('#sample')).color"),'rgb(12, 34, 56)');
  assert.match(await inspect("getComputedStyle(document.querySelector('#sample')).backgroundImage"),/data:image\/png/);
  await until(()=>inspect("document.querySelector('#pixel').naturalWidth===1"));
  assert.equal(await inspect("!!document.querySelector('script,iframe,form,[href],[ping],[onload]')"),false);
  assert.equal(await inspect("document.querySelector('meta[http-equiv]').content.includes(\"script-src 'none'\")"),true);
  await click('Stop preview');assert.equal(await host('!!document.querySelector('+j(frameSelector)+')'),false);
  // Use a real browser file handle; change the underlying bytes between refreshes.
  await host("(async()=>{const root=await navigator.storage.getDirectory();window.handle=await root.getFileHandle('live.html',{create:true});window.writePreview=async text=>{const out=await handle.createWritable();await out.write(text);await out.close()};await writePreview('<p>First render</p>');window.showOpenFilePicker=async()=>[handle]})()");
  await click('Choose files to reread on refresh');await until(()=>host("!!Array.from(document.querySelectorAll('option')).find(o=>o.value==='live.html')"));
  await click('Start preview');await until(()=>host("document.querySelector('iframe[title]')?.srcdoc.includes('First render')"));
  await host("writePreview('<p>Second render</p>')");await click('Refresh preview');await until(()=>host("document.querySelector('iframe[title]')?.srcdoc.includes('Second render')"));
  online=true;
  await host("(async()=>{Object.assign(window,await import('/apps/web/src/browser-workspace.mjs'),await import('/apps/web/src/browser-preview.mjs'))})()");
  await assert.rejects(host('authorizePreview('+j(id)+',crypto.randomUUID())'),/access denied/);
  await assert.rejects(host("renderPreview(new Map([['bad.png',async()=>new File(['<svg/>'],'bad.png')]]),'bad.png',async()=>{})"),/Invalid PNG/);
  await assert.rejects(host("renderPreview(new Map([['big.html',async()=>new File([new Uint8Array(262145)],'big.html')]]),'big.html',async()=>{})"),/size limit/);
  await host("browserWorkspace.list().then(s=>browserWorkspace.lifecycle("+j(id)+",'archive',s.projects[0].updatedAt))");
  await until(()=>host("document.body.textContent.includes('Preview access ended.') && !document.querySelector('iframe[title]')"));
  assert.equal(hits,0);
 }finally{for(const page of pages)await page.close();await delay(400);}
});
