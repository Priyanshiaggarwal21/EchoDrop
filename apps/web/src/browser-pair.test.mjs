import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile,mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {launch,until} from './chrome-test-helper.mjs';

test('two isolated Chrome profiles authenticate a direct project-scoped session',{timeout:150000},async t=>{
 const root=new URL('../../../',import.meta.url);
 const server=createServer(async(req,res)=>{
  if(req.url==='/'){res.setHeader('content-type','text/html');res.end('<title>Local pairing check</title>');return;}
  if(!/^\/(apps\/web\/src\/browser-(pair|workspace)|packages\/core\/[\w-]+)\.mjs$/.test(req.url)){res.writeHead(404).end();return;}
  try{res.setHeader('content-type','text/javascript');res.end(await readFile(new URL(req.url.slice(1),root)));}
  catch{res.writeHead(404).end();}
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+'/';
 await using a=await mkdtempDisposable(join(tmpdir(),'echo-owner-'));
 await using b=await mkdtempDisposable(join(tmpdir(),'echo-peer-'));
 const pages=[];
 try{
  for(const profile of [a,b]){
   const page=await launch(profile.path,url);pages.push(page);
   await until(()=>page.evaluate("document.title==='Local pairing check'"));
   await page.evaluate("(async()=>{const {BrowserPair}=await import('/apps/web/src/browser-pair.mjs');window.newPair=()=>new BrowserPair();Object.assign(window,await import('/apps/web/src/browser-workspace.mjs'));})()");
  }
  const host=s=>pages[0].evaluate(s),guest=s=>pages[1].evaluate(s),j=JSON.stringify;
  await host("browserWorkspace.create({name:'Approved project',origin:'new',type:'Personal Project'}).then(p=>{window.project=p})");
  const offer=()=>host('window.h=newPair(); h.offer(project.id)');
  const answer=o=>guest('window.g=newPair(); g.answer('+j(o)+')');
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
  // A genuine unanswered negotiation is left to fail through ICE or the session deadline.
  const abandoned=await offer();await answer(abandoned);
  await guest('window.unreachable=g; void 0');await host('h.close()');
  const {o,ans}=await connect();
  const identity=await host('h.peer.fingerprint');
  assert.equal(await host('h.code'),await guest('g.code'));
  await assert.rejects(guest('g.requestProject()'),/access denied/);
  await assert.rejects(host('h.accept('+j(ans)+')'),/reused answer/);
  await assert.rejects(guest('newPair().answer('+j(o)+')'),/reused invitation/);
  await guest("g.send(['project',g.scope])");await waitPhase(host,'h','closed');
  assert.match(await host('h.reason'),/before mutual approval/);
  await guest('g.close()');
  const expired=await offer();
  await guest('window.now=Date.now;Date.now=()=>now()+310000;void 0');
  await assert.rejects(guest('newPair().answer('+j(expired)+')'),/expired/);
  await guest('Date.now=now;void 0');
  const forged=JSON.parse(expired);forged[1]='0'.repeat(128);
  await assert.rejects(guest('newPair().answer('+j(j(forged))+')'),/signature/);
  await assert.rejects(host('h.accept('+j(ans)+')'),/mismatch/);
  const signedAnswer=await answer(await offer());
  await guest("crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']).then(keys=>{g.identity=keys})");
  await host('h.accept('+j(signedAnswer)+')');await waitPhase(host,'h','closed');
  assert.match(await host('h.reason'),/identity mismatch/);await guest('g.close()');
  await connect();await assert.rejects(guest("g.confirm('wrong')"),/codes differ/);
  await host('h.close()');
  async function approve(){
   const code=await host('h.code');
   await guest('g.confirm('+j(code)+')');
   await assert.rejects(guest('g.requestProject()'),/access denied/);
   await host('h.confirm('+j(code)+')');
   await waitPhase(guest,'g','approved');await waitPhase(host,'h','approved');
  }
  await connect();await approve();
  assert.equal(await host('h.peer.fingerprint'),identity);
  assert.deepEqual(await host('h.pc.getConfiguration().iceServers'),[]);
  const types=await host("h.pc.getStats().then(stats=>{const pair=[...stats.values()].find(s=>s.type==='candidate-pair'&&s.state==='succeeded');return [stats.get(pair.localCandidateId).candidateType,stats.get(pair.remoteCandidateId).candidateType]})");
  assert.deepEqual(types,['host','host']);
  await guest('g.requestProject()');await until(()=>guest("g.label==='Approved project'"));
  await guest("g.send(['project',crypto.randomUUID()])");await waitPhase(host,'h','closed');
  assert.match(await host('h.reason'),/Unauthorized/);
  await guest('g.close()');await connect();await approve();
  await host("pairingPolicy('revoke',h.peer.fingerprint)");await guest('g.requestProject()');
  await waitPhase(host,'h','closed');assert.match(await host('h.reason'),/revoked/);
  await guest('g.close()');const finalAnswer=await answer(await offer());
  await assert.rejects(host('h.accept('+j(finalAnswer)+')'),/revoked/);
  await guest('g.close()');
  const deadline=Date.now()+64000;
  while(await guest('unreachable.phase')!=='closed'&&Date.now()<deadline)await delay(500);
  assert.match(await guest('unreachable.reason'),/negotiation timed out|Direct connection lost/);
 }finally{for(const p of pages)await p.close();await delay(400);}
});
