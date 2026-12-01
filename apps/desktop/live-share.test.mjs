import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import net from 'node:net';
import {once} from 'node:events';
import {randomUUID,webcrypto,createHash,X509Certificate} from 'node:crypto';
import {startFixture} from './live-vite-fixture.mjs';
import {createTestCredentials} from './test-credentials.mjs';
import {startLiveShare} from './live-share.mjs';
import {selectLiveRoute} from './browser-live.mjs';
import {createBrowserEnrollment} from './browser-enrollment.mjs';
import {createEnrollmentHTTPS} from './browser-enrollment-https.mjs';
import {launch,until} from '../web/src/chrome-test-helper.mjs';
async function port(){const s=net.createServer().listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p;}

test('one signed project share: four viewers, dual routes, Chrome selection, replay, revocation, shutdown and restart',{timeout:90000},async t=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'echo-unified-live-')),root=await fs.realpath(temp);
 await fs.mkdir(path.join(root,'public'));await fs.writeFile(path.join(root,'index.html'),'<h1>Unified live app</h1>');
 const {vite,url}=await startFixture({configFile:false,root,logLevel:'error'});
 let appRunning=true,share,server,browser;
 t.after(async()=>{await browser?.close();await share?.stop();await server?.stop();if(appRunning)await vite.close();});
 const {certificate,key}=await createTestCredentials('localhost',[{type:2,value:'localhost'},{type:7,ip:'127.0.0.1'}]);
 const enrollmentOrigin='https://127.0.0.1:'+await port(),directOrigin='https://localhost:'+await port(),relayPort=await port(),relayOrigin='https://localhost:'+relayPort;
 const configuration={origin:enrollmentOrigin,certificate,key},projectId=randomUUID(),members=new Set();
 const options={url,root,projectId,configuration,enrollmentOrigin,deployment:{directOrigin,relayOrigin,relayPort},authorize:async(actor,id)=>{if(id!==projectId||!members.has(actor))throw Error('Removed member');}};
 share=await startLiveShare(options);
 let clock=Date.now();const seals=new Map(),enrollment=createBrowserEnrollment(path.join(root,'enrollment.json'),{
  protection:{seal(s){const id=randomUUID();seals.set(id,s);return id;},open(id){return seals.get(id);}},origin:()=>enrollmentOrigin,now:()=>clock,
  authorize:async id=>{assert.equal(id,projectId);return 'a'.repeat(64);},membership:async(_id,device,action)=>{const actor='browser:'+device.fingerprint;if(action==='accept')members.add(actor);if(action==='revoke')members.delete(actor);},
  live:(id,actor,action,selection)=>{assert.equal(id,projectId);return action==='live-status'?share.discovery(actor):share.issue(actor,selection);}
 });
 server=createEnrollmentHTTPS(configuration,enrollment,()=>[directOrigin,relayOrigin]);await server.start();
 const request=(address,headers={},body)=>new Promise((resolve,reject)=>{const r=https.request(address,{ca:certificate,agent:false,method:body?'POST':'GET',headers:{...headers,...(body?{'Content-Type':'application/json'}:{})}},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString()}));});r.on('error',reject);r.end(body?JSON.stringify(body):undefined);});
 async function proof(device,operation,payload={}){const c=await enrollment.challenge({operation,publicKey:device.publicKey,payload});return {id:c.id,signature:Buffer.from(await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},device.key,new TextEncoder().encode(c.message))).toString('base64url')};}
 const act=async(device,operation,payload)=>enrollment.prove(await proof(device,operation,payload));
 const devices=[];
 for(let i=0;i<4;i++){
  const keys=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']),device={key:keys.privateKey,publicKey:await webcrypto.subtle.exportKey('jwk',keys.publicKey)};
  const invitation=new URLSearchParams(new URL((await enrollment.local(projectId,'invite')).url).hash.slice(1)).get('invite');
  const pending=await act(device,'claim',{invitation,name:'Viewer '+i});device.fingerprint=pending.fingerprint;
  await assert.rejects(act(device,'live-status'));
  await enrollment.local(projectId,'approve',{fingerprint:pending.fingerprint,verifiedFingerprint:pending.fingerprint});await act(device,'complete');devices.push(device);
 }
 const state=await act(devices[0],'live-status');assert.equal(state.routes.length,2,JSON.stringify(share.status()));assert.equal((await request(directOrigin)).status,403);
 const probeRequest=async(url)=>{const r=await request(url,{Origin:enrollmentOrigin});return new Response(r.text,{status:r.status});};
 assert.equal((await selectLiveRoute(state,probeRequest)).routeId,'direct');
 assert.equal((await selectLiveRoute(state,async(url)=>{if(url.startsWith(directOrigin))throw Error('Changed network');return probeRequest(url);})).routeId,'relay');
 await assert.rejects(selectLiveRoute({...state,routes:[{...state.routes[0],probe:'http://localhost:2375/'}]},probeRequest));
 await assert.rejects(selectLiveRoute(state,async()=>new Response(JSON.stringify({sessionId:randomUUID()}))));
 assert.equal((await request(state.routes[0].probe,{Origin:'https://stranger.invalid'})).status,403);
 const cookies=await Promise.all(devices.map(async(d,i)=>{
  const selection={sessionId:state.sessionId,routeId:i<2?'direct':'relay'},signed=await proof(d,'live',selection),grant=await enrollment.prove(signed);
  await assert.rejects(enrollment.prove(signed));const r=await request(grant.url);assert.equal(r.status,200);assert.equal((await request(grant.url)).status,403);
  return {origin:i<2?directOrigin:relayOrigin,Cookie:r.headers['set-cookie'][0].split(';')[0]};
 }));
 await Promise.all(cookies.map(async c=>{const r=await request(c.origin+'/',{Cookie:c.Cookie});assert.equal(r.status,200);assert.match(r.text,/Unified live app/);}));
 assert.equal((await request(relayOrigin+'/',{Cookie:cookies[0].Cookie})).status,403);
 const pin=createHash('sha256').update(new X509Certificate(certificate).publicKey.export({type:'spki',format:'der'})).digest('base64');
 browser=await launch(path.join(root,'chrome'),enrollmentOrigin+'/join',['--ignore-certificate-errors-spki-list='+pin]);
 await until(()=>browser.evaluate("Boolean(document.getElementById('open-live'))"));
 const picked=await browser.evaluate(`(async()=>{const {selectLiveRoute}=await import('/browser-live.mjs');return selectLiveRoute(${JSON.stringify(state)});})()`);
 assert.equal(picked.routeId,'direct');
 await browser.close();browser=undefined;
 await enrollment.local(projectId,'revoke',{fingerprint:devices[0].fingerprint});await assert.rejects(act(devices[0],'live-status'));assert.equal((await request(directOrigin+'/',{Cookie:cookies[0].Cookie})).status,403);
 const expired=await proof(devices[1],'live-status');clock+=60001;await assert.rejects(enrollment.prove(expired));
 await share.stop();await assert.rejects(request(relayOrigin+'/',{Cookie:cookies[2].Cookie}));
 share=await startLiveShare(options);assert.notEqual(share.sessionId,state.sessionId);
 await assert.rejects(act(devices[1],'live',{sessionId:state.sessionId,routeId:'direct'}));assert.equal((await request(directOrigin+'/',{Cookie:cookies[1].Cookie})).status,403);
 assert.equal((await act(devices[1],'live-status')).running,true); // no repeated enrollment approval
 const current=await act(devices[1],'live-status'),expiring=await act(devices[1],'live',{sessionId:current.sessionId,routeId:'direct'});
 const accepted=await request(expiring.url),expiryCookie=accepted.headers['set-cookie'][0].split(';')[0];
 t.mock.timers.enable({apis:['Date'],now:Date.now()});t.mock.timers.tick(15*60000+1);
 assert.equal((await request(directOrigin+'/',{Cookie:expiryCookie})).status,403);t.mock.timers.reset();
 await vite.close();appRunning=false;assert.equal((await act(devices[1],'live-status')).running,false);
});
