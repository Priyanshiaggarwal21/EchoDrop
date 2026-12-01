import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {once} from 'node:events';
import {readFile,mkdtempDisposable,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {launch,until} from './chrome-test-helper.mjs';

test('consented OmniDrop, durable selective recovery and verified download',{timeout:480000},async t=>{
 const root=new URL('../../../',import.meta.url);
 const server=createServer(async(req,res)=>{
  const path=req.url.slice(1)||'index.html';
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
 await using downloads=await mkdtempDisposable(join(tmpdir(),'omni-download-'));
 await using c=await mkdtempDisposable(join(tmpdir(),'omni-c-'));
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
  async function closed(reason){await until(()=>guest("p.phase==='closed'"));assert.match(await guest('p.reason'),reason);}
  const small="new File([new Uint8Array(48000)],'small.bin')";
  await connect();await offer(small);await host('p.channel.send(new Uint8Array(128))');await closed(/consent/);
  await connect();await host("p.send(['omni',[p.transcript,crypto.randomUUID(),'0'.repeat(64),'offer','bad',0,'0'.repeat(64)]])");
  await closed(/project mismatch/);
  for(const [mutation,reason] of [
   ["send(bytes);send(bytes)",/Duplicate/],
   ["if(new DataView(bytes.buffer).getUint32(36)!==0)send(bytes)",/missing/],
   ["bytes[40]^=1;send(bytes)",/SHA-256 mismatch/]
  ]){
   await connect();await offer(small);
   await host("(()=>{const send=p.channel.send.bind(p.channel);p.channel.send=bytes=>{if(typeof bytes==='string')return send(bytes);"+mutation+"};})()");
   await guest('p.omni.consent()');await closed(reason);
  }
  await connect();await offer(small);
  await guest("window.orig=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(row,key){const r=orig.call(this,row,key);if(key?.[0]==='omni-chunk')this.transaction.abort();return r};void 0");
  await guest('p.omni.consent()');await closed(/interrupt|abort/i);await guest('IDBObjectStore.prototype.put=orig;void 0');
  await connect();await offer(small);await guest('p.omni.cancel()');await until(()=>host("p.omni.phase==='cancelled'"));
  await connect();await offer(small);await guest("pairingPolicy('revoke',p.peer.fingerprint)");
  await assert.rejects(guest('p.omni.consent()'),/revoked/);
  // Use a new guest identity/profile for the positive transfer after permanent revocation.
  await pages[1].close();pages[1]=await launch(c.path,url);
  await until(()=>guest('!!navigator.serviceWorker?.controller'));
  await guest("(async()=>{window.Pair=(await import('/apps/web/src/browser-pair.mjs')).BrowserPair;await (await import('/apps/web/src/browser-workspace.mjs')).browserWorkspace.list()})()");
  await connect();
  await host("const unit=new Blob([new Uint8Array(1048576).fill(165)]);window.large=new File([...Array(101).fill(unit),'tail'],'sample.bin');void 0");
  await offer('large');await guest('p.omni.consent()');
  await until(()=>guest('p.omni.bytes>=3*1048576'));
  const id=await guest('p.omni.meta.id');
  await guest('p.omni.pause()');
  // Damage one persisted chunk. Count the remaining committed chunks only after the old session closes.
  const count=await guest(`(async()=>{const db=await (await import('/apps/web/src/browser-workspace.mjs')).openBrowserWorkspaceDatabase();try{return await new Promise((ok,fail)=>{const tx=db.transaction('workspace','readwrite'),s=tx.objectStore('workspace'),key=['omni-chunk',${j(id)},0],q=s.get(key);let n;q.onsuccess=()=>{const row=q.result;new Uint8Array(row.data)[0]^=1;s.put(row,key)};const r=s.count(IDBKeyRange.bound(key,['omni-chunk',${j(id)},1000]));r.onsuccess=()=>n=r.result;tx.oncomplete=()=>ok(n);tx.onabort=fail})}finally{db.close()}})()`);
  assert.ok(count>=3);
  await connect();await offer('large');
  await host("window.peaks=[0,0,0];const send=p.channel.send.bind(p.channel);p.channel.send=data=>{send(data);if(typeof data!=='string'){peaks[0]=Math.max(peaks[0],data.byteLength);peaks[1]=Math.max(peaks[1],p.channel.bufferedAmount);peaks[2]=Math.max(peaks[2],p.omni.part.byteLength)}};void 0");
  await guest('p.omni.consent()');
  const deadline=Date.now()+250000;
  while(await guest("p.omni.phase!=='complete'")){
   assert.notEqual(await guest('p.phase'), 'closed',await guest('p.reason'));assert.ok(Date.now()<deadline);await delay(200);
  }
  await until(()=>host("p.omni.phase==='complete'"));
  const size=101*1048576+4;
  assert.equal(await host('p.omni.sentBytes'),size-(count-1)*1048576);
  assert.equal(await guest('p.omni.bytes'),size);
  const [frame,buffer,chunk]=await host('peaks');assert.equal(frame,16384);assert.ok(buffer<=256*1024);assert.equal(chunk,1048576);
  const h=createHash('sha256');for(let i=0;i<101;i++)h.update(Buffer.alloc(1048576,165));const digest=h.update('tail').digest('hex');
  assert.equal(await guest('p.omni.meta.hash'),digest);
  await pages[1].command('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads.path});
  await guest('window.showSaveFilePicker=undefined;p.omni.save()');
  const dest=join(downloads.path,'sample.bin');
  await until(async()=>{try{return (await stat(dest)).size===size;}catch{return false;}});
  const check=createHash('sha256');for await(const chunk of createReadStream(dest))check.update(chunk);assert.equal(check.digest('hex'),digest);
  await offer("new File(['different'],'sample.bin')");await assert.rejects(guest('p.omni.consent()'),/already has this name/);
  await pages[1].close();pages.pop();await delay(300);
 }finally{for(const page of pages)await page.close();await delay(400);}
});
