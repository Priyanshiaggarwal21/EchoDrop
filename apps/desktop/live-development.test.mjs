import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomBytes,X509Certificate} from 'node:crypto';
import {bundleFixture} from './test-fixtures/git-bundle.mjs';
import {execFileSync} from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import {once} from 'node:events';
import selfsigned from 'selfsigned';
import {startFixture} from './live-vite-fixture.mjs';
import {launch,until} from '../web/src/chrome-test-helper.mjs';
import {gitChanges} from './project-git.mjs';
import {devTarget,startDevGateway} from './live-dev-gateway.mjs';


test('native Git changes and verified offline bundle import retain incoming history separately',async()=>{
 await using dir=await fs.mkdtempDisposable(path.join(os.tmpdir(),'echo-git-'));const root=await fs.realpath(dir.path);
 await assert.rejects(gitChanges(root,'status'),/no Git/);execFileSync('git',['init','-q',root]);
 await fs.writeFile(path.join(root,'uncommitted.txt'),'Keep my pending work');
 const fixture=bundleFixture(),file=path.join(root,'change.bundle');await fs.writeFile(file,fixture.bytes);
 assert.match((await gitChanges(root,'import',file)).status,new RegExp(fixture.id));const incoming=await gitChanges(root,'status');assert.match(incoming.branches,/echodrop\/incoming/);
 const ref=incoming.branches.trim().split(' ')[0].replace(/^echodrop\//,'refs/echodrop/');
 await gitChanges(root,'branch',{ref,name:'received'});await assert.rejects(gitChanges(root,'branch',{ref,name:'received'}));
 assert.equal(await fs.readFile(path.join(root,'uncommitted.txt'),'utf8'),'Keep my pending work');
 const history=await gitChanges(root,'history');assert.equal(history[0].oid,fixture.id);
 const {dnaCandidates}=await import('../../packages/core/project-dna.mjs');assert.equal(dnaCandidates({project:{id:'11111111-1111-4111-8111-111111111111',createdAt:history[0].at,updatedAt:history[0].at},git:history}).events[0].sourceVersion,'commit:'+fixture.id);
 execFileSync('git',['symbolic-ref','HEAD',incoming.branches.trim().split(' ')[0].replace(/^echodrop\//,'refs/echodrop/')],{cwd:root});
 const output=path.join(root,'out.bundle');await gitChanges(root,'export',output);await assert.rejects(gitChanges(root,'export',output));
 assert.match(execFileSync('git',['bundle','list-heads',output],{cwd:root,encoding:'utf8'}),new RegExp(fixture.id));await fs.writeFile(file,fixture.bytes.subarray(0,-8));await assert.rejects(gitChanges(root,'import',file));
});
test('authenticated TLS localhost gateway serves live Vite, HMR, API, scoped cookies and revocation',{timeout:90000},async()=>{
 await using dir=await fs.mkdtempDisposable(path.join(os.tmpdir(),'echo-vite-live-'));await fs.mkdir(path.join(dir.path,'public'));await fs.writeFile(path.join(dir.path,'index.html'),'<html><head></head><body>Live fixture</body></html>');
 const backend=http.createServer((req,res)=>{
  if(req.url==='/backend/login'){res.setHeader('Set-Cookie','scoped=yes; Path=/backend; HttpOnly; Max-Age=300');res.end('logged in');}
  else if(req.url==='/backend/redirect'){res.writeHead(302,{Location:'/backend/check'});res.end();}
  else if(req.url==='/backend/outside'){res.writeHead(302,{Location:'https://outside.invalid/'});res.end();}
  else{const body=[];req.on('data',b=>body.push(b));req.on('end',()=>res.end(JSON.stringify({cookie:req.headers.cookie??'',body:Buffer.concat(body).toString(),origin:req.headers.origin??''})));}
 });backend.listen(0,'127.0.0.1');await once(backend,'listening');
 let proofWorks=true;const {vite,url}=await startFixture({root:await fs.realpath(dir.path),configFile:false,logLevel:'error',server:{host:'127.0.0.1',port:5174,strictPort:true,proxy:{'/backend':{target:'http://127.0.0.1:'+backend.address().port}}},plugins:[{name:'fixture-api',configureServer(server){server.middlewares.use((req,res,next)=>{if(!proofWorks&&req.url.startsWith('/echodrop-proof-'))return res.end('different service');next();});server.middlewares.use('/api',(req,res)=>{res.setHeader('Set-Cookie','app=local; Path=/; HttpOnly');res.end(req.headers.cookie??'empty');});}}]});
 const cert=await selfsigned.generate([{name:'commonName',value:'localhost'}],{keySize:2048,extensions:[{name:'subjectAltName',altNames:[{type:2,value:'localhost'}]}]});
 const temp=net.createServer().listen(0,'127.0.0.1');await once(temp,'listening');const port=temp.address().port;await new Promise(ok=>temp.close(ok));const origin='https://localhost:'+port;
 let valid=true,gateway;
 const options=(route,headers={})=>({hostname:'127.0.0.1',port,path:route,servername:'localhost',ca:cert.cert,headers:{Host:'localhost:'+port,...headers}});
 const get=(route,headers)=>new Promise((ok,fail)=>https.get(options(route,headers),res=>{const parts=[];res.on('data',b=>parts.push(b));res.on('end',()=>ok({status:res.statusCode,headers:res.headers,text:Buffer.concat(parts).toString()}));}).on('error',fail));
 try{
  assert.throws(()=>devTarget('http://127.0.0.1:2375'));assert.throws(()=>devTarget('http://outside.example:5173'));
  const start=async(remote=false)=>startDevGateway({remote,url,root:await fs.realpath(dir.path),origin,enrollmentOrigin:'https://enroll.test',configuration:{certificate:cert.cert,key:cert.private},projectId:'project',authorize:async(actor,p)=>{if(!valid||actor!=='viewer'||p!=='project')throw Error('Denied.');}});
  gateway=await start();assert.equal((await get('/')).status,403);await assert.rejects(gateway.issue('stranger'));
  const grant=await gateway.issue('viewer'),route=new URL(grant.url).pathname,bootstrap=await get(route),Cookie=bootstrap.headers['set-cookie'][0].split(';')[0];
  assert.equal((await get(route)).status,403);assert.match((await get('/',{Cookie})).text,/Live fixture/);
  assert.equal((await get('/api',{Cookie})).text,'empty');assert.equal((await get('/api',{Cookie})).text,'app=local');
  assert.equal((await get('/backend/login',{Cookie})).text,'logged in');
  assert.match((await get('/backend/check',{Cookie})).text,/scoped=yes/);
  assert.equal((await get('/api',{Cookie})).text,'app=local');
  assert.equal((await get('/backend/redirect',{Cookie})).headers.location,'/backend/check');
  assert.equal((await get('/backend/outside',{Cookie})).status,502);
  proofWorks=false;assert.equal((await get('/api',{Cookie})).status,403);proofWorks=true;
  assert.equal((await get('/.env',{Cookie})).status,403);assert.equal((await get('/node_modules/.vite/deps/../.env',{Cookie})).status,403);
  const client=await get('/@vite/client',{Cookie});assert.ok(!client.text.includes('/@fs/'));const runtime=await get('/_echo_vite_env',{Cookie});assert.equal(runtime.status,200,runtime.text.slice(0,1000));assert.equal((await get('/@fs/C:/private.env',{Cookie})).status,403);const token=/const wsToken = "([^"]+)"/.exec(client.text)?.[1];assert.ok(token);
  const {socket,initial}=await new Promise((ok,fail)=>{const req=https.request(options('/?token='+token,{Cookie,Origin:origin,Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Protocol':'vite-hmr','Sec-WebSocket-Version':'13','Sec-WebSocket-Key':randomBytes(16).toString('base64')}));req.on('upgrade',(_r,s,head)=>ok({socket:s,initial:head}));req.on('response',r=>{r.resume();fail(Error('Upgrade denied.'));});req.on('error',fail);req.end();});
  let traffic=initial;
  socket.on('data',part=>{traffic=Buffer.concat([traffic,part]);assert.ok(traffic.length<65536);});
  await until(()=>traffic.includes('connected'));
  vite.ws.send({type:'custom',event:'echo-test-update',data:1});await until(()=>traffic.includes('echo-test-update'));
  const pin=createHash('sha256').update(new X509Certificate(cert.cert).publicKey.export({format:'der',type:'spki'})).digest('base64');
  const browser=await launch(path.join(dir.path,'viewer'),'about:blank',['--ignore-certificate-errors-spki-list='+pin,'--no-proxy-server']);
  try{
   const fresh=await gateway.issue('viewer');await browser.command('Page.navigate',{url:fresh.url});
   await until(async()=>await browser.evaluate("location.pathname==='/'&&document.body?.innerText.includes('Live fixture')").catch(()=>false));
   assert.equal(await browser.evaluate("fetch('/api').then(r=>r.text())"),'empty');
   const posted=await browser.evaluate("fetch('/backend/check',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({value:42})}).then(r=>r.json())");
   assert.equal(posted.body,'{"value":42}');assert.equal(posted.origin,'http://'+url);
   await browser.command('Page.reload');await until(async()=>await browser.evaluate("document.readyState==='complete'&&document.body?.innerText.includes('Live fixture')").catch(()=>false));
   assert.equal(await browser.evaluate("fetch('/api').then(r=>r.text())"),'app=local');
  }finally{await browser.close();}
  const closed=once(socket,'close');valid=false;assert.equal((await get('/',{Cookie})).status,403);await closed;valid=true;
  const again=await gateway.issue('viewer');assert.equal((await get(new URL(again.url).pathname)).status,200);await gateway.stop();gateway=null;await assert.rejects(get('/',{Cookie}));gateway=await start(true);assert.equal(gateway.remote,true);assert.equal((await get('/',{Cookie})).status,403);
  const remoteGrant=await gateway.issue('viewer');assert.equal((await get(new URL(remoteGrant.url).pathname)).status,200);
  await vite.close();await assert.rejects(gateway.issue('viewer'));
 }finally{await gateway?.stop();await vite.close();backend.closeAllConnections();await new Promise(ok=>backend.close(ok));}
});
