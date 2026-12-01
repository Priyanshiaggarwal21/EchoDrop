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
test('nested sync, concurrent delegated approvals, protected replacement and encrypted recovery',{timeout:420000},async t=>{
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
   await page.evaluate("(async()=>{Object.assign(window,await import('/apps/web/src/browser-sync.mjs'));Object.assign(window,await import('/apps/web/src/browser-omni.mjs'),await import('/apps/web/src/browser-baselines.mjs'));window.w=browserWorkspace;window.get=async id=>(await w.list()).projects.find(x=>x.id===id);window.edit=async(id,patch)=>w.update(id,patch,(await get(id)).updatedAt)})()");return page;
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
  const ids=[project],grant={role:'editor',contexts:[],files:true,approvals:true};
  const file=(i,contents,base)=>ev(i,'importProjectFile('+j(ids[i])+',new File(['+j(contents)+'],"index.ts"),'+j(base)+',undefined,"src/api/index.ts")');
  const rows=i=>ev(i,'fileList('+j(ids[i])+')');
  const view=i=>ev(i,'baselineView('+j(ids[i])+')');
  const approve=async(i,choice)=>ev(i,'approveBaseline('+j(ids[i])+','+j((await view(i)).heads)+(choice?','+j(choice):'')+')');
  await assert.rejects(host('importProjectFile('+j(project)+',new File(["x"],".env"),null)'),/Secret-Safe/);
  await assert.rejects(host('importProjectFile('+j(project)+',new File(["x"],"x"),null,undefined,"../x")'),/filename|path/i);
  await host("(async()=>{window.originalWrite=(await import('/apps/web/src/browser-omni-store.mjs')).IncomingFile.prototype.write; (await import('/apps/web/src/browser-omni-store.mjs')).IncomingFile.prototype.write=async()=>{throw new DOMException('Storage quota reached','QuotaExceededError')};})()");
  await assert.rejects(file(0,'quota failure',null),/quota/i);assert.equal((await rows(0)).length,0);
  await host("(async()=>{(await import('/apps/web/src/browser-omni-store.mjs')).IncomingFile.prototype.write=originalWrite;})()");
  await file(0,'original',null);const first=(await rows(0))[0].head;const initial=(await approve(0)).heads[0];
  await host('protectBaseline('+j(project)+','+j(initial)+')');
  for(const i of [1,2]){await pair(i);await round(i,grant);ids[i]=await ev(i,'g.sync.dest');await ev(i,'g.sync.requestFile('+j(first)+')');await until(()=>ev(i,"g.omni?.phase==='complete'"));await host('h'+i+'.close()');}
  for(const i of [1,2]){await file(i,'offline '+i,first.hash);await approve(i);}
  await pair(1);await round(1);await pair(2);await round(2);
  const state=await view(0);assert.equal(state.heads.length,2);assert.equal(state.protectedId,initial);
  const conflicts=(await host('changes('+j(project)+')')).conflicts;assert.equal(conflicts.length,1);assert.equal(conflicts[0].path,'file/src/api/index.ts');
  await host('resolve('+[j(project),j(conflicts[0].id),j(conflicts[0].revision),'"remote"'].join(',')+')');await round(2);
  const desired=(await rows(0))[0].head;
  await host('h2.sync.requestFile('+j(desired)+')');await until(()=>host("h2.omni?.phase==='complete'"));
  const chosen=state.entries.find(x=>x.body[6][0].hash===desired.hash).body[2];
  const resolved=await approve(0,chosen);assert.equal(resolved.heads.length,1);assert.equal(resolved.protectedId,resolved.heads[0]);
  assert.equal((await rows(0))[0].head.hash,desired.hash);
  await host("const block=new Uint8Array(1048576).fill(65);window.repeatFile=new File([block,block,block],'repeat.txt');void 0");
  await host('importProjectFile('+j(project)+',repeatFile,null,async()=>true,"nested/repeat.txt")');
  const archive=await host("w.exportBackup('strong backup passphrase').then(async b=>Array.from(new Uint8Array(await b.arrayBuffer())))");
  assert.ok(archive.length<2*1048576,'Identical chunks should be stored once');
  await ev(3,'window.data=new Uint8Array('+archive.length+');void 0');
  for(let offset=0;offset<archive.length;offset+=65536)await ev(3,'data.set('+j(archive.slice(offset,offset+65536))+','+offset+');void 0');
  await assert.rejects(ev(3,"w.importBackup(new Blob([data.slice(0,-1)]),'strong backup passphrase')"));
  assert.equal((await ev(3,'w.list()')).projects.length,0);
  await pages[3].close();pages[3]=await open(d);assert.equal((await ev(3,'w.list()')).projects.length,0);
  await ev(3,'window.data=new Uint8Array('+archive.length+');void 0');
  for(let offset=0;offset<archive.length;offset+=65536)await ev(3,'data.set('+j(archive.slice(offset,offset+65536))+','+offset+');void 0');
  await ev(3,"w.importBackup(new Blob([data]),'strong backup passphrase')");
  assert.deepEqual(await ev(3,'fileList('+j(project)+')'),await rows(0));
  await assert.rejects(ev(3,"w.importBackup(new Blob([data]),'strong backup passphrase')"),/empty workspace/);
  const recovered=await ev(3,'baselineView('+j(project)+')');assert.equal(recovered.recovered.body[2],resolved.protectedId);assert.equal(await ev(3,'readProtectedText('+j(project)+','+j(resolved.protectedId)+',"src/api/index.ts")'),'offline 2');
  await pair(3);await round(3,{role:'viewer',contexts:[],files:true,checkpoints:true});ids[3]=await ev(3,'g.sync.dest');
  const readonly=await view(3);assert.equal(readonly.heads[0],resolved.protectedId);
  await assert.rejects(approve(3),/Delegated approval/);
  await assert.rejects(file(3,'unauthorized',desired.hash),/permission/);
  await ev(3,'g.sync.requestFile('+j(desired)+')');await until(()=>ev(3,"g.omni?.phase==='complete'"));
  await ev(3,'protectBaseline('+j(ids[3])+','+j(resolved.protectedId)+')');
  assert.equal(await ev(3,'readProtectedText('+j(ids[3])+','+j(resolved.protectedId)+',"src/api/index.ts")'),'offline 2');
 }finally{await Promise.allSettled(pages.map(p=>p.close()));}
});
