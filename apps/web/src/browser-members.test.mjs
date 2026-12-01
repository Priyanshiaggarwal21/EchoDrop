import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile,mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {launch,until} from './chrome-test-helper.mjs';

test('three authenticated members reconcile scoped metadata through the source',{timeout:150000},async t=>{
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
 await using c=await mkdtempDisposable(join(tmpdir(),'echo-member-'));
 const pages=[];
 try{
  async function open(profile){
   const page=await launch(profile.path,url);
   await until(()=>page.evaluate("document.title==='Local pairing check'"));
   await page.evaluate("(async()=>{const {BrowserPair}=await import('/apps/web/src/browser-pair.mjs');window.newPair=()=>new BrowserPair();Object.assign(window,await import('/apps/web/src/browser-workspace.mjs'));})()");
   await page.evaluate("(async()=>{Object.assign(window,await import('/apps/web/src/browser-sync.mjs'));window.w=browserWorkspace;window.get=async id=>(await w.list()).projects.find(x=>x.id===id);window.edit=async(id,patch)=>w.update(id,patch,(await get(id)).updatedAt)})()");return page;
  }

  pages.push(await open(a),await open(b),await open(c));
  const ev=(i,s)=>pages[i].evaluate(s),host=s=>ev(0,s),j=JSON.stringify;
  const project=await host("w.create({name:'Shared',origin:'new',type:'Personal Project'}).then(p=>p.id)");
  const other=await host("w.create({name:'Other',origin:'new',type:'Personal Project'}).then(p=>p.id)");
  const shared=await host('w.saveContext('+j(project)+',"Design","Shared").then(c=>c.id)');
  const hidden=await host('w.saveContext('+j(project)+',"Finance","Owner only").then(c=>c.id)');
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
  await pair(1);await round(1,{role:'editor',contexts:[shared]});
  await pair(2);await round(2,{role:'editor',contexts:[]});
  const ds=[project,await ev(1,'g.sync.dest'),await ev(2,'g.sync.dest')];
  assert.equal(new Set(ds).size,3);
  assert.deepEqual(await ev(1,'w.contexts('+j(ds[1])+').then(cs=>cs.map(c=>c.name))'),['Design']);
  assert.equal(await ev(2,'w.contexts('+j(ds[2])+').then(cs=>cs.length)'),0);
  let report=await host('changes('+j(project)+')');
  assert.equal(report.members.length,2);assert.equal(new Set(report.members.map(m=>m.peer)).size,2);
  await host('h1.close();h2.close()');
  await ev(1,'edit('+j(ds[1])+',{name:"First proposal",description:"First independent edit"})');
  await ev(2,'edit('+j(ds[2])+',{name:"Second proposal",status:"Active"})');
  await pair(1);await round(1);await pair(2);await round(2);
  report=await host('changes('+j(project)+')');const conflict=report.conflicts.find(e=>e.path==='name');
  assert.ok(conflict);assert.equal(conflict.local,'First proposal');assert.equal(conflict.remote,'Second proposal');
  await host('resolve('+[j(project),j(conflict.id),j(conflict.revision),'"remote"'].join(',')+')');
  await round(2);await round(1);
  for(const i of [0,1,2]){const p=await ev(i,'get('+j(ds[i])+')');assert.equal(p.name,'Second proposal');assert.equal(p.description,'First independent edit');assert.equal(p.status,'Active');}
  assert.ok((await ev(2,'changes('+j(ds[2])+')')).history.some(e=>e.origin?.actor===report.members[0].peer));
  const seen=await ev(1,'changes('+j(ds[1])+').then(r=>r.received)');
  await pages[1].close();pages[1]=await open(b);await pair(1);await round(1);
  assert.equal(await ev(1,'changes('+j(ds[1])+').then(r=>r.received)'),seen);
  // Inject a correctly signed context creation outside member 2's grant.
  const attack=async(i,path)=>{
   const h='h'+i;
   await host(h+'.sync.invite()');await phase(i,'g','invited',true);
   await ev(i,'(()=>{const send=g.sync.send.bind(g.sync);g.sync.send=async(k,d)=>{await send(k,d);if(k==="want"){const l=(await access()).syncLinks.find(l=>l.dest===g.sync.dest);await send("change",{id:crypto.randomUUID(),actor:l.actor,seq:l.mine.length+1,seen:l.remote.length,base:l.remote.at(-1)?.id??null,path:'+j(path)+',value:'+(path==='name'?'"Denied"':'["Injected","Denied"]')+',decision:null})}}})()');
   await ev(i,'g.sync.consent()');await until(()=>host(h+".phase==='closed'"));assert.match(await host(h+'.reason'),/permission/);
  };
  await attack(2,hidden);assert.equal(await host('w.contexts('+j(project)+').then(cs=>cs.length)'),2);
  await pair(2,other);await round(2,{role:'viewer',contexts:[]});
  const viewer=await ev(2,'g.sync.dest');await assert.rejects(ev(2,'edit('+j(viewer)+',{name:"Denied"})'),/read-only/);
  await attack(2,'name');assert.equal((await host('get('+j(other)+')')).name,'Other');
  await ev(1,'w.contexts('+j(ds[1])+').then(([c])=>w.saveContext('+j(ds[1])+',c.name,"Updated by first editor",c.id,c.updatedAt))');
  await round(1);
  assert.equal((await host('w.contexts('+j(project)+')')).find(c=>c.id===shared).purpose,'Updated by first editor');
  const removed=report.members[0].peer;await host('removeMember('+j(project)+','+j(removed)+')');
  await until(()=>host("h1.phase==='closed'"));assert.match(await host('h1.reason'),/removed/);
  await assert.rejects(host('pairingPolicy("check",'+j(removed)+','+j(project)+')'),/removed/);
  assert.equal(await host('pairingPolicy("check",'+j(removed)+','+j(other)+')'),'Other');
  await pair(2);await round(2);assert.equal((await ev(2,'get('+j(ds[2])+')')).name,'Second proposal');assert.equal((await ev(2,'w.contexts('+j(ds[2])+')')).length,0);
  await pages[0].close();pages[0]=await open(a);
  assert.ok((await host('changes('+j(project)+')')).members.find(m=>m.peer===removed).removed);
 }finally{await Promise.allSettled(pages.map(p=>p.close()));}
});
