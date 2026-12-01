import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile,mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {launch,until} from './chrome-test-helper.mjs';

test('two isolated profiles reconcile durable project revisions',{timeout:150000},async t=>{
 const root=new URL('../../../',import.meta.url);
 const server=createServer(async(req,res)=>{
  if(req.url==='/'){res.setHeader('content-type','text/html');res.end('<title>Local pairing check</title>');return;}
  if(!/^\/(apps\/web\/src\/browser-(pair|workspace|sync|baselines|omni-store)|packages\/(?:core|transfer)\/[\w-]+)\.mjs$/.test(req.url)){res.writeHead(404).end();return;}
  try{res.setHeader('content-type','text/javascript');res.end(await readFile(new URL(req.url.slice(1),root)));}
  catch{res.writeHead(404).end();}
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+'/';
 await using a=await mkdtempDisposable(join(tmpdir(),'echo-owner-'));
 await using b=await mkdtempDisposable(join(tmpdir(),'echo-peer-'));
 const pages=[];
 try{
  async function open(profile){
   const page=await launch(profile.path,url);
   await until(()=>page.evaluate("document.title==='Local pairing check'"));
   await page.evaluate("(async()=>{const {BrowserPair}=await import('/apps/web/src/browser-pair.mjs');window.newPair=()=>new BrowserPair();Object.assign(window,await import('/apps/web/src/browser-workspace.mjs'));})()");
   await page.evaluate("(async()=>{Object.assign(window,await import('/apps/web/src/browser-sync.mjs'));window.w=browserWorkspace;window.get=async id=>(await w.list()).projects.find(x=>x.id===id);window.edit=async(id,patch)=>w.update(id,patch,(await get(id)).updatedAt)})()");return page;
  }
  pages.push(await open(a),await open(b));
  const host=s=>pages[0].evaluate(s),guest=s=>pages[1].evaluate(s),j=JSON.stringify;
  await host("browserWorkspace.create({name:'Approved project',origin:'new',type:'Personal Project'}).then(p=>{window.project=p})");
  const offer=()=>host('window.h?.close();window.h=newPair(); h.offer(project.id)');
  const answer=o=>guest('window.g?.close();window.g=newPair(); g.answer('+j(o)+')');
  async function waitPhase(evaluate,name,phase){
   await until(async()=>{
    const [state,reason]=await evaluate('['+name+'.phase,'+name+'.reason]');
    if(state==='closed' && phase!=='closed')throw Error(reason);
    return state===phase;
   });
  }
  async function connect(){
   const o=await offer(),ans=await answer(o);
   await host('h.accept('+j(ans)+')');
   await Promise.all([waitPhase(host,'h','compare codes'),waitPhase(guest,'g','compare codes')]);
   return {o,ans};
  }
  async function paired(){
   await connect();await Promise.all([host('h.confirm(h.code)'),guest('g.confirm(g.code)')]);
   await until(()=>host('h.approved'));await until(()=>guest('g.approved'));
  }
  async function phase(ev,p,expected){
   await until(async()=>{const [phase,reason,state]=await ev('['+p+'.phase,'+p+'.reason,'+p+'.sync?.phase]');
    if(phase==='closed')throw Error(reason);return state===expected;});
  }
  async function start(){
   await host('h.synchronization().then(s=>s.invite())');await phase(guest,'g','invited');
  }
  async function finish(){
   await guest('g.sync.consent()');await Promise.all([phase(host,'h','finished'),phase(guest,'g','finished')]);
  }
  async function round(){await start();await finish();}
  await host("w.saveContext(project.id,'Research','Original').then(c=>{window.ctx=c.id})");
  await guest("w.create({name:'Approved project',origin:'new',type:'Personal Project'}).then(p=>{window.other=p.id})");
  await paired();await start();
  assert.equal((await guest('w.list()')).projects.length,1);
  await finish();
  const dest=await guest('g.sync.dest'),source=await host('project.id');assert.notEqual(dest,source);
  assert.notEqual(dest,await guest('other'));
  await guest('window.d='+j(dest));await guest('w.contexts(d).then(cs=>{window.ctx=cs[0].id})');
  assert.notEqual(await guest('ctx'),await host('ctx'));
  assert.equal(await guest('w.contexts(other).then(cs=>cs.length)'),0);
  await host('h.close()');await guest('g.close()');
  await host("edit(project.id,{description:'From owner',name:'Owner rename'})");
  await guest("edit(d,{status:'Active',name:'Peer rename'})");
  await host("w.contexts(project.id).then(([c])=>w.saveContext(project.id,'Field Notes',c.purpose,c.id,c.updatedAt))");
  await guest("w.contexts(d).then(([c])=>w.saveContext(d,c.name,'Offline peer notes',c.id,c.updatedAt))");
  await paired();await round();
  for(const [ev,id] of [[host,'project.id'],[guest,'d']]){
   const p=await ev('get('+id+')');assert.equal(p.description,'From owner');assert.equal(p.status,'Active');
   const [c]=await ev('w.contexts('+id+')');assert.equal(c.name,'Field Notes');assert.equal(c.purpose,'Offline peer notes');
   assert.equal((await ev('changes('+id+')')).conflicts.length,1);
  }
  assert.equal((await guest('get(d)')).name,'Peer rename');assert.equal((await host('get(project.id)')).name,'Owner rename');
  await host("changes(project.id).then(r=>resolve(project.id,r.conflicts[0].id,r.conflicts[0].revision,'remote'))");
  await round();assert.equal((await host('get(project.id)')).name,'Peer rename');assert.equal((await guest('changes(d)')).conflicts.length,0);
  await host("edit(project.id,{description:'Committed before ACK'})");
  await start();
  await guest("const send=g.sync.send.bind(g.sync);g.sync.send=(kind,data)=>kind==='ack'?g.close('test interruption'):send(kind,data);void 0");
  await guest('g.sync.consent()');await until(()=>guest("g.phase==='closed'"));
  assert.equal((await guest('get(d)')).description,'Committed before ACK');
  const journal=await guest('changes(d)');await pages[1].close();pages[1]=await open(b);await guest('window.d='+j(dest));
  await paired();await round();assert.equal((await guest('changes(d)')).received,journal.received);
  assert.equal((await host('changes(project.id)')).sent,(await host('changes(project.id)')).total);
  // Duplicate signed changes and tampered signed fields fail before a second mutation.
  await host("edit(project.id,{pinned:true})");
  await host("window.orig=h.send.bind(h);h.send=f=>{orig(f);if(f[0]==='sync'&&f[1][0][5]==='change')orig(f)};void 0");
  await start();await guest('g.sync.consent()');await until(()=>guest("g.phase==='closed'"));assert.match(await guest('g.reason'),/duplicate|Stale/);
  await paired();await host("edit(project.id,{description:'Authentic'})");
  await host("window.orig=h.send.bind(h);h.send=f=>{if(f[0]==='sync'&&f[1][0][5]==='change')f[1][0][6].value='Forgery';orig(f)};void 0");
  await start();await guest('g.sync.consent()');await until(()=>guest("g.phase==='closed'"));assert.match(await guest('g.reason'),/signature/);
  assert.equal((await guest('get(d)')).description,'Committed before ACK');
  await paired();await round();
  await host("w.contexts(project.id).then(([c])=>w.saveContext(project.id,'Owner context',c.purpose,c.id,c.updatedAt))");
  await guest("w.contexts(d).then(([c])=>w.saveContext(d,'Guest context',c.purpose,c.id,c.updatedAt))");
  await round();await guest("changes(d).then(r=>resolve(d,r.conflicts[0].id,r.conflicts[0].revision,'local'))");await round();
  assert.equal((await host('w.contexts(project.id)'))[0].name,'Guest context');
  await guest("get(d).then(p=>w.lifecycle(d,'archive',p.updatedAt))");
  await host("edit(project.id,{description:'Concurrent with archive'})");
  await round();assert.ok((await host('changes(project.id)')).conflicts.some(c=>c.path==='archived'));
  assert.ok((await guest('changes(d)')).conflicts.some(c=>c.path==='description'));
  assert.equal((await host('get(project.id)')).archivedAt,undefined);
  await paired();await start();
  await guest("g.sync.dest=crypto.randomUUID();g.sync.send('accept',null)");
  await until(()=>host("h.phase==='closed'"));assert.match(await host('h.reason'),/consent|mismatch/);
  await paired();await start();
  await guest("(()=>{const original=g.sync.send.bind(g.sync);g.sync.send=async(k,data)=>{await original(k,data);if(k==='want'){const r=await changes(d),actor=await g.sync.actor();await original('change',{actor,id:crypto.randomUUID(),seq:r.total+1,seen:r.received,base:r.history.filter(e=>e.actor!==actor).at(-1)?.id??null,path:'projectMembers',value:'admin',decision:null})}}})()");
  await guest('g.sync.consent()');await until(()=>host("h.phase==='closed'"));assert.match(await host('h.reason'),/change path/);
  for(const [ev,id] of [[host,'project.id'],[guest,'d']]){
   const result=await ev("(async()=>{const {access}=await import('/apps/web/src/browser-workspace.mjs');const s=await access();return [s.collaboration.principals.length,...s.collaboration.projectMembers.filter(m=>m.projectId==="+id+").map(m=>[m.role,m.principalId===s.collaboration.localPrincipalId])]})()");
   assert.deepEqual(result,[1,['owner',true]]);
  }
  await paired();await start();await guest("pairingPolicy('revoke',g.peer.fingerprint)");
  await assert.rejects(guest('g.sync.consent()'),/revoked/);
  assert.equal((await guest('w.list()')).projects.length,2);
 }finally{for(const p of pages)await p.close();await delay(400);}
});
