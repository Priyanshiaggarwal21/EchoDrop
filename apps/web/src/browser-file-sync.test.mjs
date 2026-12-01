import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile,mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {launch,until} from './chrome-test-helper.mjs';

async function serve(t){
 const root=new URL('../../../',import.meta.url);
 const server=createServer(async(req,res)=>{
  if(req.url==='/'){res.setHeader('content-type','text/html');res.end('<title>Local pairing check</title>');return;}
  if(!/^\/(apps\/web\/src\/browser-[\w-]+|packages\/(?:core|transfer)\/[\w-]+)\.(?:mjs|js)$/.test(req.url)){res.writeHead(404).end();return;}
  try{res.setHeader('content-type','text/javascript');let bytes=await readFile(new URL(req.url.slice(1),root));if(req.url.endsWith('browser-sha256.js'))bytes=Buffer.concat([bytes,Buffer.from('\nexport {sha256File};')]);res.end(bytes);}
  catch{res.writeHead(404).end();}
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+'/';
 return url;
}
test('project file revisions, interrupted verified bytes and disconnected member isolation',{timeout:420000},async t=>{
 const url=await serve(t);
 await using a=await mkdtempDisposable(join(tmpdir(),'echo-owner-'));
 await using b=await mkdtempDisposable(join(tmpdir(),'echo-peer-'));
 await using c=await mkdtempDisposable(join(tmpdir(),'echo-member-'));
 await using d=await mkdtempDisposable(join(tmpdir(),'echo-file-member-'));
 const pages=[];
 try{
  async function open(profile){
   const page=await launch(profile.path,url);await setup(page);return page;
  }
  async function setup(page){
   await until(()=>page.evaluate("document.title==='Local pairing check'"));
   await page.evaluate("(async()=>{const {BrowserPair}=await import('/apps/web/src/browser-pair.mjs');window.newPair=()=>new BrowserPair();Object.assign(window,await import('/apps/web/src/browser-workspace.mjs'));})()");
   await page.evaluate("(async()=>{Object.assign(window,await import('/apps/web/src/browser-sync.mjs'));Object.assign(window,await import('/apps/web/src/browser-omni.mjs'));window.w=browserWorkspace;window.get=async id=>(await w.list()).projects.find(x=>x.id===id);window.edit=async(id,patch)=>w.update(id,patch,(await get(id)).updatedAt)})()");return page;
  }

  pages.push(await open(a),await open(b),await open(c),await open(d));
  const ev=(i,s)=>pages[i].evaluate(s),host=s=>ev(0,s),j=JSON.stringify;
  const project=await host("w.create({name:'Shared',origin:'new',type:'Personal Project'}).then(p=>p.id)");
  async function phase(i,p,expected,sync=false){
   await until(async()=>{const [state,reason,status]=await ev(i,'['+p+'.phase,'+p+'.reason,'+p+'.sync?.phase]');
    if(state==='closed')throw Error(reason);return (sync?status:state)===expected;});
  }
  async function pair(i,source=project){
   const h='h'+i,o=await host('window.'+h+'?.close();window.'+h+'=newPair();'+h+'.offer('+j(source)+')');
   const ans=await ev(i,'window.g?.close();window.g=newPair();g.answer('+j(o)+')');
   await host(h+'.accept('+j(ans)+')');await Promise.all([phase(0,h,'compare codes'),phase(i,'g','compare codes')]);
   await Promise.all([host(h+'.confirm('+h+'.code)'),ev(i,'g.confirm(g.code)')]);
   await Promise.all([phase(0,h,'approved'),phase(i,'g','approved')]);
  }
  async function round(i,grant){
   const h='h'+i;
   await host(h+'.synchronization().then(s=>s.invite('+(grant?j(grant):'')+'))');await phase(i,'g','invited',true);
   await ev(i,'g.sync.consent()');await Promise.all([phase(0,h,'finished',true),phase(i,'g','finished',true)]);
  }
  const grant={role:'editor',contexts:[],files:true},dest=[project];
  async function head(i){return ev(i,'fileList('+j(dest[i])+').then(rows=>rows[0].head)');}
  async function local(i,contents,base){return ev(i,'importProjectFile('+j(dest[i])+',new File(['+j(contents)+'],"data.bin"),'+j(base)+')');}
  async function offer(i){
   await host('h'+i+'.transfer().then(t=>t.offerProject('+j(await head(0))+'))');
   await until(()=>ev(i,"g.omni?.phase==='incoming'"));await ev(i,'g.omni.consent()');
  }
  async function disconnect(i){await host('h'+i+'.close()');await ev(i,'g.close()');}
  for(const i of [1,2,3]){
   await pair(i);await round(i,i===3?{role:'editor',contexts:[]}:grant);
   dest[i]=await ev(i,'g.sync.dest');await disconnect(i);
  }
  await host("const unit=new Blob([new Uint8Array(1048576).fill(59)]);window.large=new File([...Array(101).fill(unit),'tail'],'data.bin');void 0");
  await host('importProjectFile('+j(project)+',large,null,async scan=>scan.limitations.length>0)');
  const manifest=await head(0);assert.equal(manifest.size,101*1048576+4);
  await pair(3);await round(3);assert.equal((await ev(3,'fileList('+j(dest[3])+')')).length,0);
  await assert.rejects(host('h3.transfer().then(t=>t.offerProject('+j(manifest)+'))'),/file-enabled/);await disconnect(3);
  await pair(1);await round(1);await offer(1);
  await until(()=>ev(1,'g.omni.bytes>=3*1048576'));await ev(1,'g.omni.pause()');
  assert.equal(await ev(1,'fileList('+j(dest[1])+').then(r=>r[0].verified.length)'),0);
  await pages[1].command('Page.navigate',{url:'about:blank'});await until(()=>ev(1,"location.href==='about:blank'"));
  await pages[1].command('Page.navigate',{url});await setup(pages[1]);
  await pair(1);await round(1);await offer(1);
  for(let n=0;n<900;n++){
   const state=await ev(1,'[g.phase,g.reason,g.omni.phase]');assert.notEqual(state[0],'closed',state[1]);if(state[2]==='complete')break;
   await delay(200);
  }
  assert.equal(await ev(1,'g.omni.phase'),'complete');
  assert.ok(await host('h1.omni.sentBytes')<=manifest.size-3*1048576);
  assert.equal(await ev(1,'g.omni.verify()'),manifest.hash);
  await disconnect(1);await pair(2);await round(2);await disconnect(2);
  // Three members remain online while the source has no workspace, session or network connection.
  await pages[0].command('Page.navigate',{url:'about:blank'});await until(()=>host("location.href==='about:blank'"));
  await pages[0].command('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await local(1,'first offline edit',manifest.hash);await local(2,'second offline edit',manifest.hash);
  await assert.rejects(local(2,'stale overwrite',manifest.hash),/File changed/);
  await assert.rejects(local(3,'unapproved file',null),/permission/);
  await ev(1,'edit('+j(dest[1])+',{description:"Offline description"})');
  const o=await ev(1,'window.relay=newPair();relay.offer('+j(dest[1])+')');
  const ans=await ev(2,'window.remote=newPair();remote.answer('+j(o)+')');await ev(1,'relay.accept('+j(ans)+')');
  await Promise.all([phase(1,'relay','compare codes'),phase(2,'remote','compare codes')]);
  await Promise.all([ev(1,'relay.confirm(relay.code)'),ev(2,'remote.confirm(remote.code)')]);await phase(1,'relay','approved');
  await assert.rejects(ev(1,'relay.synchronization().then(s=>s.invite('+j(grant)+'))'),/Replica/);
  await ev(1,'relay.close()');await ev(2,'remote.close()');
  await pages[3].close();pages.pop();
  await pages[0].command('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await pages[0].command('Page.navigate',{url});await setup(pages[0]);await pair(1);await round(1);await disconnect(1);await pair(2);await round(2);
  const rep=await host('changes('+j(project)+')'),conflict=rep.conflicts.find(x=>x.path==='file/data.bin');assert.ok(conflict);
  await host('resolve('+[j(project),j(conflict.id),j(conflict.revision),'"remote"'].join(',')+')');await round(2);
  assert.equal((await head(0)).hash,(await head(2)).hash);
  await host('h2.sync.requestFile('+j(await head(0))+')');await until(()=>host("h2.omni?.phase==='complete'"));
  const files=await host('fileList('+j(project)+')');assert.equal(files[0].verified.length,2);
  assert.equal((await host('get('+j(project)+')')).description,'Offline description');
  await round(2);assert.equal((await host('fileList('+j(project)+')'))[0].verified.length,2);
  // A real quota failure aborts the chunk transaction without publishing a head.
  await host("window.originalPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(row,key){if(key?.[0]==='omni-chunk')throw new DOMException('Quota exceeded','QuotaExceededError');return originalPut.call(this,row,key)};void 0");
  await assert.rejects(host('importProjectFile('+j(project)+',new File(["x"],"quota.bin"),null)'),/Quota/);
  await host('IDBObjectStore.prototype.put=originalPut;void 0');
  assert.equal((await host('fileList('+j(project)+')')).length,1);
  const peer=await host('h2.peer.fingerprint');await host('removeMember('+j(project)+','+j(peer)+')');
  await assert.rejects(host('h2.omni.offerProject('+j(await head(0))+')'));
 }finally{await Promise.allSettled(pages.map(p=>p.close()));}
});

test('device session budget, slot reuse and verified file bytes after browser restart',{timeout:90000},async t=>{
 const url=await serve(t);
 await using profile=await mkdtempDisposable(join(tmpdir(),'echo-file-budget-'));
 let page=await launch(profile.path,url);
 const ev=code=>page.evaluate(code);
 async function ready(){
  await until(()=>ev("document.title==='Local pairing check'"));
  await ev("(async()=>{Object.assign(window,await import('/apps/web/src/browser-pair.mjs'),await import('/apps/web/src/browser-workspace.mjs'),await import('/apps/web/src/browser-sync.mjs'),await import('/apps/web/src/browser-omni.mjs'));})()");
 }
 try{
  await ready();
  await ev("Object.defineProperty(navigator,'deviceMemory',{value:1,configurable:true});void 0");
  assert.equal(await ev('sessionCapacity()'),2);
  const project=await ev("browserWorkspace.create({name:'Budget',type:'Personal Project',origin:'new'}).then(p=>p.id)");
  await ev('window.id='+JSON.stringify(project));
  await ev("window.sessions=[new BrowserPair(),new BrowserPair(),new BrowserPair()];sessions[0].offer(id)");
  await ev('sessions[1].offer(id)');await assert.rejects(ev('sessions[2].offer(id)'),/session budget/);
  await ev('sessions[0].close();window.replacement=new BrowserPair();replacement.offer(id)');
  await ev('replacement.close();sessions[1].close()');
  await ev('importProjectFile(id,new File(["restart evidence"],"persist.txt"),null)');
  const expected=await ev('fileList(id)');
  await page.close();page=null;await delay(700);page=await launch(profile.path,'about:blank');await page.command('Page.navigate',{url});await ready();
  const rows=await ev('fileList('+JSON.stringify(project)+')');assert.deepEqual(rows,expected);
  // Reopen the actual encrypted chunk, authenticate it and compare its contents.
  const text=await ev('(async()=>{const {binding,IncomingFile}=await import("/apps/web/src/browser-omni-store.mjs");const meta='+JSON.stringify(rows[0].head)+',ns=["EchoDrop project file v1",'+JSON.stringify(project)+',meta.hash];const id=await binding([...ns,meta.name,meta.size]);const file=await IncomingFile.reserve({...meta,id},ns,null,true);try{return new TextDecoder().decode((await file.read(0)).bytes);}finally{file.close()}})()');
  assert.equal(text,'restart evidence');
 }catch(e){t.diagnostic(String(e.stack));throw e;}finally{await page?.close();}
});

test('membership admission after 32 persisted bindings and refusal at the journal byte budget',{timeout:90000},async t=>{
 const url=await serve(t);
 await using a=await mkdtempDisposable(join(tmpdir(),'echo-registry-source-'));
 await using b=await mkdtempDisposable(join(tmpdir(),'echo-registry-peer-'));
 const pages=[];
 try{
  for(const profile of [a,b]){
   const page=await launch(profile.path,url);pages.push(page);await until(()=>page.evaluate("document.title==='Local pairing check'"));
   await page.evaluate("(async()=>{Object.assign(window,await import('/apps/web/src/browser-pair.mjs'),await import('/apps/web/src/browser-workspace.mjs'),await import('/apps/web/src/browser-sync.mjs'));window.create=name=>browserWorkspace.create({name,type:'Personal Project',origin:'new'}).then(p=>p.id)})()");
  }
  const source=s=>pages[0].evaluate(s),peer=s=>pages[1].evaluate(s),j=JSON.stringify;
  const p=await source('create("Retained bindings")'),q=await source('create("Budget boundary")');
  // Fixture represents 32 persistent removal tombstones, not 32 live connections.
  await source('access(s=>{s.syncLinks=Array.from({length:32},(_,i)=>({source:'+j(p)+',local:'+j(p)+',dest:crypto.randomUUID(),host:true,peer:i.toString(16).padStart(64,"0"),actor:"f".repeat(64),removed:true,grant:{role:"viewer",contexts:[]},contexts:{},mine:[],remote:[],conflicts:{},ack:0}))})');
  async function admit(project){
   const o=await source('window.h?.close();window.h=new BrowserPair();h.offer('+j(project)+')');
   const ans=await peer('window.g?.close();window.g=new BrowserPair();g.answer('+j(o)+')');
   await source('h.accept('+j(ans)+')');await until(()=>source('h.verified'));await until(()=>peer('g.verified'));
   await Promise.all([source('h.confirm(h.code)'),peer('g.confirm(g.code)')]);await until(()=>source('h.approved'));await until(()=>peer('g.approved'));
   await source('h.synchronization().then(s=>s.invite({role:"viewer",contexts:[]}))');await until(()=>peer("g.sync?.phase==='invited'"));await peer('g.sync.consent()');
  }
  await admit(p);await until(()=>source("h.sync.phase==='finished'"));
  assert.equal(await source('changes('+j(p)+').then(r=>r.members.length)'),33);
  // Full-sized historical descriptions exercise the actual UTF-8 admission budget.
  await source('access(s=>{const l=s.syncLinks[0];l.mine=Array.from({length:4096},(_,i)=>({id:crypto.randomUUID(),actor:l.actor,path:"description",value:"\\u00e9".repeat(2000),seq:i+1,seen:0,base:null,decision:null}))})');
  await admit(q);await until(()=>source("h.phase==='closed'"));assert.match(await source('h.reason'),/admission budget/);
  assert.equal(await source('access().then(s=>s.syncLinks.length)'),33);
 }finally{await Promise.allSettled(pages.map(p=>p.close()));}
});
