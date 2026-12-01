import assert from 'node:assert/strict';
import {test} from 'node:test';

import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile,mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {launch,until} from './chrome-test-helper.mjs';

test('browser contract consent, real CORS observations, isolation and recovery', {timeout:90000},async t=>{
 const root=new URL('../../../',import.meta.url);
 const server=createServer(async(req,res)=>{
  const path=req.url.slice(1)||'index.html';
  const source=/^(apps\/web\/src\/browser-(contracts|intentions|workspace)|packages\/core\/[\w-]+)\.mjs$/.test(path);
  if(!source&&!/^(index\.html|sw\.js|workspace[\w.-]*|assets\/[\w.-]+)$/.test(path)){res.writeHead(404).end();return;}
  try{const bytes=await readFile(new URL(source?path:'apps/web/dist/'+path,root));
   res.setHeader('Content-Type',path.endsWith('html')?'text/html':path.endsWith('css')?'text/css':path.endsWith('woff2')?'font/woff2':path.endsWith('webmanifest')?'application/manifest+json':path.endsWith('svg')?'image/svg+xml':'text/javascript');res.end(bytes);
  }catch{res.writeHead(404).end();}
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+'/';

 const observations=[];
 let mode='pass',redirected=false;
 const api=createServer((req,res)=>{
  if(req.url==='/sink'){redirected=true;res.end();return;}
  if(mode!=='denied')res.setHeader('Access-Control-Allow-Origin',new URL(url).origin);
  if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');res.writeHead(204).end();return;}
  observations.push({url:req.url,authorization:req.headers.authorization,cookie:req.headers.cookie});
  if(mode==='redirect'){res.writeHead(307,{location:'/sink'}).end();return;}
  if(mode!=='hidden')res.setHeader('Access-Control-Expose-Headers','X-Count');
  res.writeHead(200,{'Content-Type':'application/json','X-Count':'4'});
  res.end(JSON.stringify({ok:mode==='bad'?1:true,private:'private-response-marker'}));
 });
 api.listen(0,'127.0.0.1');await once(api,'listening');t.after(()=>api.close());
 const origin='http://127.0.0.1:'+api.address().port;
 const response={description:'ok',headers:{'X-Count':{required:true,schema:{type:'integer'}}},content:{'application/json':{schema:{type:'object',properties:{ok:{type:'boolean'}},required:['ok']},example:{ok:true}}}};
 const doc={openapi:'3.0.3',info:{title:'Inventory',version:'1'},components:{securitySchemes:{token:{type:'http',scheme:'bearer'}}},paths:{
  '/test':{get:{responses:{200:response}}},
  '/secure/{id}':{get:{parameters:[{in:'path',name:'id',required:true,schema:{type:'integer'}}],security:[{token:[]}],responses:{200:response}}}
 }};
 await using profile=await mkdtempDisposable(join(tmpdir(),'echo-api-'));
 let page=await launch(profile.path,url);
 const ev=code=>page.evaluate(code),j=JSON.stringify;
 const connect=async()=>{
  await until(()=>ev("document.body?.textContent.includes('Browser workspace')"));
  await ev("(async()=>{Object.assign(window,await import('/apps/web/src/browser-workspace.mjs'),await import('/apps/web/src/browser-contracts.mjs'));})()");
 };
 try{
  await connect();
  const create=name=>ev('browserWorkspace.create('+j({name,type:'Personal Project',origin:'new'})+')');
  const p=(await create('Contract tests')).id,other=(await create('Isolated')).id;
  const ctx=(await ev('browserWorkspace.saveContext('+j(p)+',"Scope","Private")')).id;
  const args=j(p)+','+j(ctx);
  const load=(side,source)=>ev('importContract('+args+','+j(side)+','+j(source)+')');
  await assert.rejects(load('expected','openapi: 3.0.3'),/JSON/);
  await assert.rejects(load('expected',j({...doc,openapi:'3.1.0'})));
  const contractId=(await load('expected',j(doc))).records[0].id;
  const changed=structuredClone(doc);delete changed.paths['/test'];
  const right=(await load('implemented',j(changed))).records.at(-1).id;
  assert.ok((await ev('compareLocal('+args+','+j(contractId)+','+j(right)+')')).comparisons[0].findings>0);
  const base={contractId,origin,method:'get',route:'/test'};
  const secure={...base,route:'/secure/{id}',fixture:'{"parameters":{"path:id":8}}',scheme:'token',credential:'private-token-marker'};
  const review=(config,scope=args)=>ev('reviewRequest('+scope+','+j(config)+').then(v=>{window.pending=v})');
  const send=confirmation=>ev('executeRequest('+args+',window.pending,'+confirmation+')');
  await assert.rejects(review(base,j(other)+','+j(ctx)),/access/);
  await assert.rejects(review(base,j(p)+',undefined'),/unavailable/);
  await assert.rejects(review({...secure,credential:'',scheme:''}),/credential/);
  await assert.rejects(review({...secure,fixture:'{}'}),/parameter/);
  await review(base);await assert.rejects(send(false),/confirmed/);
  await assert.rejects(send(true),/confirmed/);assert.equal(observations.length,0);
  await ev("document.cookie='localCookie=private'");
  await review(secure);assert.equal((await send(true)).reports.at(-1).state,'PASS');
  assert.deepEqual(observations.at(-1),{url:'/secure/8',authorization:'Bearer private-token-marker',cookie:undefined});
  await assert.rejects(send(true),/confirmed/);
  for(const [scenario,expected] of [['bad','FAIL'],['hidden','BLOCKED'],['denied','BLOCKED'],['redirect','BLOCKED']]){
   mode=scenario;await review(base);assert.equal((await send(true)).reports.at(-1).state,expected,scenario);
  }
  assert.equal(redirected,false);
  await page.close();page=await launch(profile.path,url+'#'+p);await connect();
  const saved=await ev('contractView('+args+')');
  assert.equal(saved.reports.length,5);assert.equal(saved.comparisons.length,1);assert.doesNotMatch(j(saved),/private-(response|token)-marker/);
  assert.deepEqual(saved.records.find(r=>r.id===contractId).fields.document.paths['/test'].get.responses[200].content['application/json'].example,{ok:true});
  assert.equal((await ev('contractView('+j(other)+')')).records.length,0);
  await until(()=>ev("!!Array.from(document.querySelectorAll('summary')).find(s=>s.textContent==='Contracts and API Handshake')"));
  await ev("Array.from(document.querySelectorAll('summary')).find(s=>s.textContent==='Contracts and API Handshake').click()");
  await until(()=>ev("!!document.querySelector('textarea[name=fixture]')"));
  mode='pass';
  const beforeImport=observations.length;
  await ev("(()=>{const f=Array.from(document.querySelectorAll('label')).find(l=>l.textContent==='Load JSON').querySelector('input');const d=new DataTransfer();d.items.add(new File(["+j(j(doc))+"],'inventory.json'));f.files=d.files;f.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await until(()=>ev("Array.from(document.querySelectorAll('label')).find(l=>l.textContent.startsWith('OpenAPI JSON')).querySelector('textarea').value.length>0"));
  await ev("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Validate and import').click()");
  await until(()=>ev("Array.from(document.querySelectorAll('option')).some(o=>o.value==='get /test')"));
  await ev("(()=>{const op=Array.from(document.querySelectorAll('option')).find(o=>o.value==='get /test').parentElement;op.value='get /test';op.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await ev("(()=>{const input=document.querySelector('input[name=origin]');input.value="+j(origin)+";input.form.requestSubmit();})()");
  await until(()=>ev("Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Confirm and send once')"));
  assert.equal(observations.length,beforeImport);
  await ev("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Confirm and send once').click()");
  await until(()=>ev("document.body.textContent.includes('HTTP 200')"));
  assert.equal(observations.length,beforeImport+1);
  await ev("access(s=>{s.apiContracts[0].reports[0].state='FAIL'})");
  await assert.rejects(ev('contractView('+args+')'),/Invalid browser observation/);
 }finally{await page.close();}
});


