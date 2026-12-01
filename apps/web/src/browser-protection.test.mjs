import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFile, mkdtempDisposable } from 'node:fs/promises';
import { once } from 'node:events';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { launch, until } from './chrome-test-helper.mjs';

const root = new URL('../../../',import.meta.url);
const digest = data => 'sha256-'+createHash('sha256').update(data).digest('base64');
test('production offline releases and encrypted profile recovery', {timeout:120000}, async t => {
  let online = true, release = 1;
  const index = await readFile(new URL('apps/web/dist/index.html',root),'utf8');
  const nextIndex = index.replace('<html','<html data-release="2"');
  const server = createServer(async (req,res) => {
    const path = req.url.slice(1);
    const source = /^(apps\/web\/src\/browser-workspace|packages\/core\/[\w-]+)\.mjs$/.test(path);
    if(!online || (!source && !/^(|index\.html|sw\.js|workspace\.webmanifest|workspace-icon\.svg|assets\/[\w.-]+)$/.test(path))) {
      res.writeHead(503).end(); return;
    }
    try {
      let body = await readFile(new URL(source ? path : 'apps/web/dist/'+(path || 'index.html'),root));
      if(release>1 && (!path || path==='index.html')) body=nextIndex;
      if(release>1 && path==='sw.js') body=body.toString().replace(digest(index),release===2?digest('broken'):digest(nextIndex)).replace(/(const cacheName = prefix \+ ')[\da-f]+/, '$1release'+release);
      res.writeHead(200,{'Cache-Control':'no-store','Content-Type':path.endsWith('css')?'text/css':path.endsWith('js')?'text/javascript':path.endsWith('woff2')?'font/woff2':path.endsWith('svg')?'image/svg+xml':path.endsWith('webmanifest')?'application/manifest+json':'text/html'}).end(body);
    } catch { res.writeHead(404).end(); }
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening'); t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port+'/';
  await using source=await mkdtempDisposable(join(tmpdir(),'echo-source-'));
  await using fresh=await mkdtempDisposable(join(tmpdir(),'echo-restore-'));
  let page=await launch(source.path,url);
  const ev=code=>page.evaluate(code);
  const visible=async text=>{
    try { await until(()=>ev('document.body?.textContent.includes('+JSON.stringify(text)+')')); }
    catch { throw Error('Expected '+text+' at '+await ev('location.href')+'; page: '+await ev("document.body?.innerText.slice(0,600)")); }
  };
  const connect=()=>ev("(async()=>{window.store=(await import('/apps/web/src/browser-workspace.mjs')).browserWorkspace})()");
  try {
    await until(()=>ev('!!navigator.serviceWorker?.controller')); await connect();
    const project=await ev("store.create({name:'Private offline project',type:'Personal Project',origin:'new'})");
    const context=await ev("store.saveContext("+JSON.stringify(project.id)+",'Private context','Purpose')");
    const stored=await ev("(async()=>{const db=await new Promise((ok,fail)=>{const r=indexedDB.open('echodrop-browser-workspace');r.onsuccess=()=>ok(r.result);r.onerror=fail});try{const row=await new Promise((ok,fail)=>{const r=db.transaction('workspace').objectStore('workspace').get('state');r.onsuccess=()=>ok(r.result);r.onerror=fail});return new TextDecoder().decode(row.bytes)}finally{db.close()}})()");
    assert.ok(!stored.includes('Private offline project'));assert.ok(!stored.includes('Private context'));
    const cached=await ev("(async()=>{const entries=[];for(const name of await caches.keys()){const cache=await caches.open(name);for(const request of await cache.keys()){const response=await cache.match(request);const body=await response.text();entries.push({url:request.url,project:body.includes('Private offline project'),context:body.includes('Private context')})}}return entries})()");
    assert.ok(cached.some(entry=>new URL(entry.url).pathname.endsWith('/index.html')));
    assert.ok(cached.some(entry=>/\/assets\/BrowserProjectTools-[\w-]+\.js$/.test(new URL(entry.url).pathname)));
    assert.ok(cached.some(entry=>/\/assets\/ProjectHub-[\w-]+\.js$/.test(new URL(entry.url).pathname)));
    assert.ok(cached.every(entry=>new URL(entry.url).origin===new URL(url).origin&&!entry.project&&!entry.context));
    const secret='correct horse from local test';
    const backup=await ev("(async()=>{const file=await store.exportBackup("+JSON.stringify(secret)+");return Array.from(new Uint8Array(await file.arrayBuffer()))})()");
    assert.ok(!Buffer.from(backup).includes('Private offline project'));
    await ev("location.hash="+JSON.stringify(project.id));
    online=false;
    await page.command('Page.reload'); await visible('Private context');
    await page.close(); page=await launch(source.path,url+'#'+project.id); await visible('Private context');
    assert.equal(await ev("fetch('/peer/token').then(r=>r.status)"),503);
    online=true;
    const install = () => ev("(async()=>{const r=await navigator.serviceWorker.ready;return new Promise((resolve,reject)=>{r.addEventListener('updatefound',()=>{const w=r.installing;w.onstatechange=()=>{if(['installed','redundant'].includes(w.state))resolve(w.state)}},{once:true});r.update().catch(reject)})})()");
    release=2; assert.equal(await install(),'redundant');
    release=3; assert.equal(await install(),'installed');
    assert.equal(await ev('document.documentElement.dataset.release'),undefined);
    await page.close(); page=await launch(source.path,url+'#'+project.id); await visible('Private context');
    await until(()=>ev("document.documentElement.dataset.release==='2'"));
    await page.close(); page=await launch(fresh.path,url); await visible('No projects yet.'); await connect();
    await ev('window.backup=new Uint8Array('+JSON.stringify(backup)+');void 0');
    const restore=(pass=secret,bytes='backup')=>ev('store.importBackup(new Blob(['+bytes+']),'+JSON.stringify(pass)+')');
    await assert.rejects(restore('incorrect secret phrase'),/Incorrect recovery/);
    await assert.rejects(restore(secret,'backup.slice(0,-1)'),/damaged backup/);
    await ev("window.originalPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){const req=originalPut.apply(this,args);if(args[1]==='state')this.transaction.abort();return req};void 0");
    await assert.rejects(restore(),/abort/i);
    await ev('IDBObjectStore.prototype.put=originalPut;void 0');
    assert.equal((await ev('store.list()')).projects.length,0);
    await ev("IDBObjectStore.prototype.put=function(){throw new DOMException('Full','QuotaExceededError')};void 0");
    await assert.rejects(restore(),/quota exceeded/);
    await ev('IDBObjectStore.prototype.put=originalPut;void 0');
    await restore();
    assert.deepEqual((await ev('store.list()')).projects,[project]);
    assert.deepEqual(await ev('store.contexts('+JSON.stringify(project.id)+')'),[context]);
    await assert.rejects(restore(),/empty workspace/);
    await ev("navigator.storage.persist=async()=>false;document.querySelector('details').open=true;Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Request persistent storage').click()");
    await visible('Persistence denied');
    await ev("new Promise((ok,fail)=>{const r=indexedDB.open('echodrop-browser-workspace',2);r.onsuccess=()=>{r.result.close();ok(true)};r.onerror=fail})");
    await assert.rejects(ev('store.list()'),/newer than this version/);
    await page.command('Page.enable');
    await page.command('Page.addScriptToEvaluateOnNewDocument',{source:"window.echoDesktop={};navigator.serviceWorker.register=()=>{window.unexpectedWorker=true;throw Error('unexpected worker')}"});
    await page.command('Page.reload'); await until(()=>ev("document.readyState==='complete' && !!window.echoDesktop"));
    assert.equal(await ev("!!window.unexpectedWorker || !!document.querySelector('link[rel=manifest]')"),false);
  } catch(error) { t.diagnostic(String(error)); throw error; } finally {await page.close(); await new Promise(ok=>setTimeout(ok,400)); }
});

