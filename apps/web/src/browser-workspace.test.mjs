import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {mkdtempDisposable,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {launch,until} from './chrome-test-helper.mjs';
import {once} from 'node:events';

const root=new URL('../../../',import.meta.url);
test('independent Chrome workspace lifecycle and recovery', {timeout:90000}, async t=>{
  const server=createServer(async(req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    const source=path==='/apps/web/src/browser-workspace.mjs'||/^\/packages\/core\/[a-z-]+\.mjs$/.test(path);
    const file=source?path.slice(1):path==='/'?'apps/web/dist/index.html':/^\/assets\/[\w.-]+$/.test(path)?'apps/web/dist'+path:null;
    try{
      if(!file)throw Error();
      const body=await readFile(new URL(file,root));
      res.setHeader('Content-Type',file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':file.endsWith('.woff2')?'font/woff2':'text/javascript');res.end(body);
    }catch{res.writeHead(404).end();}
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening'); t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port+'/';
  await using profile=await mkdtempDisposable(join(tmpdir(),'echodrop-browser-test-'));
  let page=await launch(profile.path,url);
  try {
    const ev=expression=>page.evaluate(expression);
    const visible=text=>until(()=>ev('document.body?.innerText.includes('+JSON.stringify(text)+')'));
    await visible('No projects yet.');
    assert.equal(await ev('typeof window.echoDesktop'),'undefined');
    await ev("document.querySelector('a[href=\"#create\"]').click()");
    await visible('Start with an idea.');
    await ev(`const input=document.querySelector('input[required]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'First project');input.dispatchEvent(new Event('input',{bubbles:true}));`);
    await ev("document.querySelector('form button[type=submit]').click()");
    await visible('Save project');
    const first=await ev('location.hash.slice(1)');
    const connect="globalThis.store=(await import('/apps/web/src/browser-workspace.mjs')).browserWorkspace";
    await ev('(async()=>{'+connect+'})()');
    const second=await ev("store.create({name:'Second',type:'Personal Project',origin:'new'})");
    const context=await ev("store.saveContext(location.hash.slice(1),'First context','Private purpose')");
    assert.deepEqual(await ev('store.contexts('+JSON.stringify(second.id)+')'),[]);
    await assert.rejects(ev('store.saveContext('+JSON.stringify(second.id)+',"Bad","",'+JSON.stringify(context.id)+')'),/access denied/);
    const revision=second.updatedAt;
    await ev('store.update('+JSON.stringify(second.id)+',{name:"Updated"},'+JSON.stringify(revision)+')');
    await assert.rejects(ev('store.update('+JSON.stringify(second.id)+',{name:"Stale"},'+JSON.stringify(revision)+')'),/changed in another tab/);
    await page.command('Page.reload');await visible('First context');
    await page.close();page=await launch(profile.path,url+'#'+first);
    await visible('First context');await ev("location.hash='';");await visible('Updated');
    await ev("document.querySelector('a[href=\"#"+second.id+"\"]').click()");
    await visible('Save project');assert.equal(await ev("document.body?.innerText.includes('First context')"),false);
    await ev("globalThis.originalIDB=Object.getOwnPropertyDescriptor(window,'indexedDB');void Object.defineProperty(window,'indexedDB',{value:undefined,configurable:true})");
    await ev('(async()=>{'+connect+'})()');
    await assert.rejects(ev('store.list()'),/IndexedDB enabled/);await ev('void Object.defineProperty(window,"indexedDB",originalIDB)');
    const damage=operation=>ev(`new Promise((ok,fail)=>{const r=indexedDB.open('echodrop-browser-workspace');r.onsuccess=()=>{const db=r.result,tx=db.transaction('workspace','readwrite'),s=tx.objectStore('workspace');${operation};tx.oncomplete=()=>{db.close();ok(true)};tx.onabort=()=>fail(tx.error)}})`);
    await damage("const get=s.get('state');get.onsuccess=()=>{const row=get.result;s.put(row,'test-original');new Uint8Array(row.bytes)[0]^=1;s.put(row,'state')}");
    await assert.rejects(ev('store.list()'),/missing, damaged/);
    await damage("const get=s.get('test-original');get.onsuccess=()=>s.put(get.result,'state')");
    assert.equal((await ev('store.list()')).projects.length,2);
    await damage("s.delete('key')");
    await assert.rejects(ev('store.list()'),/missing, damaged/);
    await page.command('Page.reload');await visible('Existing data was preserved');
  }finally{await page.close();}
});


